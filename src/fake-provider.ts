import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { Json } from './provider';

const KEY = 'sk_spec';
const SECRET = 'whsec_spec';

/**
 * A payment provider for the specs: the API of request 26, kept in memory. What happens at the provider
 * (a traveller paying, an account enabled, a refund or a payout settled) is the spec's to say, and is
 * told to the application by a signed webhook.
 */
export async function fakeProvider() {
  const objects = new Map<string, Json>();
  const transactions: Json[] = [];
  const replays = new Map<string, { status: number; body: Json }>();
  let target = '';
  const fee = (amount: number) => 25 + Math.floor((amount * 14) / 1000);

  const handle = (method: string, url: string, body: Json): { status: number; body: Json | Json[] } => {
    const [path, query] = url.split('?');
    const [, resource, id] = path.split('/');
    if (method === 'GET' && resource === 'transactions') {
      const date = new URLSearchParams(query).get('date') ?? '';
      return { status: 200, body: transactions.filter(each => String(each.at).startsWith(date)) };
    }
    if (method === 'GET') return objects.has(id) ? { status: 200, body: objects.get(id)! } : { status: 404, body: {} };
    const prefix = { accounts: 'acct', payments: 'pay', refunds: 're', payouts: 'po' }[resource];
    if (!prefix) return { status: 404, body: {} };
    const created: Json = { id: `${prefix}_${randomUUID()}`, ...body };
    if (resource === 'accounts')
      Object.assign(created, { status: 'pending', onboardingUrl: `https://fake/${created.id}` });
    if (resource === 'payments')
      Object.assign(created, { status: 'requires_payment', fee: 0, refunded: 0, payUrl: `https://fake/${created.id}` });
    if (resource === 'refunds') {
      const payment = objects.get(String(body.payment));
      if (!payment || Number(body.amount) > Number(payment.amount) - Number(payment.refunded))
        return { status: 400, body: { error: 'too much' } };
      created.status = 'pending';
    }
    if (resource === 'payouts') {
      if (objects.get(String(body.account))?.status !== 'enabled')
        return { status: 400, body: { error: 'not enabled' } };
      created.status = 'pending';
    }
    objects.set(String(created.id), created);
    return { status: 201, body: created };
  };

  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      if (request.headers.authorization !== `Bearer ${KEY}`) {
        response.writeHead(401).end();
        return;
      }
      const key = request.headers['idempotency-key'];
      const replayKey = `${request.url} ${String(key)}`;
      const result =
        typeof key === 'string' && replays.has(replayKey)
          ? replays.get(replayKey)!
          : handle(request.method ?? 'GET', request.url ?? '/', raw ? (JSON.parse(raw) as Json) : {});
      if (typeof key === 'string') replays.set(replayKey, result as { status: number; body: Json });
      response.writeHead(result.status, { 'content-type': 'application/json' }).end(JSON.stringify(result.body));
    });
  });
  const url = await new Promise<string>(resolve =>
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(server.address() as { port: number }).port}`)),
  );

  /** Tells the application, signed; gives the status it answered. */
  const send = async (type: string, data: Json, { age = 0, secret = SECRET, id = `evt_${randomUUID()}` } = {}) => {
    const created = Math.floor(Date.now() / 1000) - age;
    const body = JSON.stringify({ id, type, created, data });
    const signature = createHmac('sha256', secret).update(`${created}.${body}`).digest('hex');
    const response = await fetch(target, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'provider-signature': `t=${created},v1=${signature}` },
      body,
    });
    return response.status;
  };
  const record = (type: string, amount: number, object: Json) =>
    transactions.push({
      id: randomUUID(),
      type,
      amount,
      reference: object.reference,
      object: object.id,
      at: new Date().toISOString(),
    });
  const of = (resource: string) => [...objects.values()].filter(each => String(each.id).startsWith(resource));

  return {
    settings: { paymentProviderUrl: url, paymentProviderKey: KEY, webhookSecret: SECRET },
    attach: (address: string) => (target = `${address}/v1/payments/webhook`),
    objects,
    transactions,
    send,
    payments: (reference: string) => of('pay_').filter(each => each.reference === reference),
    refunds: (reference: string) => of('re_').filter(each => each.reference === reference),
    payouts: (reference: string) => of('po_').filter(each => each.reference === reference),
    account: async (id: string, status: string) => {
      objects.get(id)!.status = status;
      return send('account.updated', objects.get(id)!);
    },
    pay: async (id: string) => {
      const payment = objects.get(id)!;
      Object.assign(payment, { status: 'succeeded', fee: fee(Number(payment.amount)) });
      record('charge', Number(payment.amount), payment);
      record('fee', -Number(payment.fee), payment);
      return send('payment.succeeded', payment);
    },
    settle: async (id: string, ok = true) => {
      const object = objects.get(id)!;
      object.status = ok ? 'succeeded' : 'failed';
      const refund = id.startsWith('re_');
      if (ok && refund) (objects.get(String(object.payment))!.refunded as number) += Number(object.amount);
      if (ok) record(refund ? 'refund' : 'payout', -Number(object.amount), object);
      return send(`${refund ? 'refund' : 'payout'}.${ok ? (refund ? 'succeeded' : 'paid') : 'failed'}`, object);
    },
    fee,
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
}

export type FakeProvider = Awaited<ReturnType<typeof fakeProvider>>;
