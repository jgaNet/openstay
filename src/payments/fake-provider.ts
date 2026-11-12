import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';
import { CURRENCIES } from '../listings/currencies';

/**
 * The fee the provider's schedule charges a payment of `amount` (the currency's minor unit) in `currency` (request 90): 1.4 per cent of
 * the amount, rounded half up to the minor unit, plus 25 in EUR, GBP and CHF, or plus 40 in JPY.
 */
export function feeSchedule(amount: number, currency: string): number {
  return Math.floor((14 * amount + 500) / 1000) + (currency === 'JPY' ? 40 : 25);
}

/**
 * What the next `POST /accounts` or `POST /payments` does: answers, fails before opening anything, opens the account or
 * payment and then fails, or answers something that is not what the API says.
 */
export type ProviderMode = 'ok' | 'down' | 'opened-then-down' | 'malformed';

/** A payment the fake provider holds: what was asked for and in what currency, its status there, and where it is paid. */
export interface FakePayment {
  id: string;
  amount: number;
  currency: string;
  reference: string;
  status: string;
  payUrl: string;
  /** The fee the schedule charges for the payment, given in `payment.succeeded` (request 90). */
  fee: number;
}

/** A refund the fake provider holds: the payment it refunds, what was asked for and in what currency, its status there, and the booking it is for. */
export interface FakeRefund {
  id: string;
  payment: string;
  amount: number;
  currency: string;
  reference: string;
  status: string;
}

/** A payout the fake provider holds: the account it pays, what was asked for and in what currency, the booking it is for, and its status there. */
export interface FakePayout {
  id: string;
  account: string;
  amount: number;
  currency: string;
  reference: string;
  status: string;
}

/** A transaction the fake provider reports for a day: as the API answers it, `at` being the moment it happened. */
export interface FakeTransaction {
  id: string;
  type: string;
  amount: number;
  currency: string;
  reference: string;
  object: string;
  at: string;
}

/** One request the provider received: its method, path, headers and parsed body. */
export interface ReceivedRequest {
  method: string;
  path: string;
  headers: IncomingMessage['headers'];
  body: unknown;
}

/** An account the fake provider holds. */
export interface FakeAccount {
  id: string;
  reference: string;
  status: string;
  onboardingUrl: string;
}

/**
 * The payment provider on this machine, for tests. It answers the account and payment routes of the provider's API for one
 * key, honours `Idempotency-Key` as the provider does (the same key again gets the first answer), and records every request
 * it receives.
 */
export interface FakeProvider {
  readonly url: string;
  readonly requests: ReceivedRequest[];
  readonly accounts: Map<string, FakeAccount>;
  readonly payments: Map<string, FakePayment>;
  readonly refunds: Map<string, FakeRefund>;
  readonly payouts: Map<string, FakePayout>;
  /** The transactions the provider reports, as a test sets them: `GET /transactions?date=` answers those whose `at` is that day. */
  readonly transactions: FakeTransaction[];
  mode: ProviderMode;
  setStatus(id: string, status: string): void;
  close(): Promise<void>;
}

export async function startFakeProvider(key: string): Promise<FakeProvider> {
  const requests: ReceivedRequest[] = [];
  const accounts = new Map<string, FakeAccount>();
  const payments = new Map<string, FakePayment>();
  const refunds = new Map<string, FakeRefund>();
  const payouts = new Map<string, FakePayout>();
  const transactions: FakeTransaction[] = [];
  const answers = new Map<string, { code: number; body: unknown }>();
  let opened = 0;
  let paid = 0;
  let refunded = 0;
  let paidOut = 0;
  const provider: { mode: ProviderMode } = { mode: 'ok' };

  const server: Server = createServer((request, response) => {
    let text = '';
    request.setEncoding('utf8');
    request.on('data', chunk => (text += chunk));
    request.on('end', () => {
      const path = request.url ?? '';
      requests.push({
        method: request.method ?? '',
        path,
        headers: request.headers,
        body: text === '' ? undefined : JSON.parse(text),
      });
      answer(request, response, text);
    });
  });

  function answer(request: IncomingMessage, response: ServerResponse, text: string) {
    const send = (code: number, body: unknown) => {
      response.writeHead(code, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    if (request.headers.authorization !== `Bearer ${key}`) {
      return send(401, { message: 'the key is wrong' });
    }
    const url = new URL(request.url ?? '', 'http://provider.test');
    if (request.method === 'GET' && url.pathname === '/fees') {
      if (provider.mode === 'down') {
        return send(500, { message: 'unavailable' });
      }
      if (provider.mode === 'malformed') {
        return send(200, { id: 'malformed' });
      }
      const amount = url.searchParams.get('amount') ?? '';
      const currency = url.searchParams.get('currency') ?? '';
      if (!/^\d+$/.test(amount) || !(CURRENCIES as readonly string[]).includes(currency)) {
        return send(400, { message: 'the amount and the currency are asked' });
      }
      return send(200, { fee: feeSchedule(Number(amount), currency) });
    }
    if (request.method === 'GET' && url.pathname === '/transactions') {
      if (provider.mode === 'down') {
        return send(500, { message: 'unavailable' });
      }
      if (provider.mode === 'malformed') {
        return send(200, { id: 'malformed' });
      }
      const day = url.searchParams.get('date');
      return send(
        200,
        transactions.filter(transaction => transaction.at.slice(0, 10) === day),
      );
    }
    const idempotencyKey = request.headers['idempotency-key'];
    if (
      request.method === 'POST' &&
      (request.url === '/accounts' ||
        request.url === '/payments' ||
        request.url === '/refunds' ||
        request.url === '/payouts')
    ) {
      if (typeof idempotencyKey === 'string' && answers.has(idempotencyKey)) {
        const first = answers.get(idempotencyKey)!;
        return send(first.code, first.body);
      }
      if (provider.mode === 'down') {
        return send(500, { message: 'unavailable' });
      }
      if (provider.mode === 'malformed') {
        return send(201, { id: 'malformed' });
      }
      const asked = JSON.parse(text) as {
        reference: string;
        amount?: number;
        currency?: string;
        payment?: string;
        account?: string;
      };
      // A payment, refund or payout is in EUR when the request names no currency (request 26).
      const currency = asked.currency ?? 'EUR';
      let answered: { code: number; body: unknown };
      if (request.url === '/accounts') {
        opened += 1;
        const id = `acct_${opened}`;
        const account: FakeAccount = {
          id,
          reference: asked.reference,
          status: 'pending',
          onboardingUrl: `https://onboarding.example.test/${id}`,
        };
        accounts.set(id, account);
        answered = { code: 201, body: account };
      } else if (request.url === '/refunds') {
        const payment = payments.get(asked.payment ?? '');
        if (payment === undefined) {
          return send(404, { message: 'no such payment' });
        }
        // A refund is in its payment's currency, and no other (request 87).
        if (currency !== payment.currency) {
          return send(400, { message: 'the refund is in another currency than its payment' });
        }
        // What is left to refund is the payment less every refund not failed.
        const refundedSoFar = [...refunds.values()]
          .filter(refund => refund.payment === payment.id && refund.status !== 'failed')
          .reduce((sum, refund) => sum + refund.amount, 0);
        if ((asked.amount ?? 0) > payment.amount - refundedSoFar) {
          return send(400, { message: 'the amount exceeds what is left to refund' });
        }
        refunded += 1;
        const refund: FakeRefund = {
          id: `re_${refunded}`,
          payment: payment.id,
          amount: asked.amount ?? 0,
          currency,
          reference: asked.reference,
          status: 'pending',
        };
        refunds.set(refund.id, refund);
        answered = { code: 201, body: refund };
      } else if (request.url === '/payouts') {
        // A payout is made only to an account the provider has enabled: any other is refused, and nothing is opened.
        const account = accounts.get(asked.account ?? '');
        if (account === undefined || account.status !== 'enabled') {
          return send(400, { message: 'the account is not enabled' });
        }
        paidOut += 1;
        const payout: FakePayout = {
          id: `po_${paidOut}`,
          account: account.id,
          amount: asked.amount ?? 0,
          currency,
          reference: asked.reference,
          status: 'pending',
        };
        payouts.set(payout.id, payout);
        answered = { code: 201, body: payout };
      } else {
        paid += 1;
        const id = `pay_${paid}`;
        const payment: FakePayment = {
          id,
          amount: asked.amount ?? 0,
          currency,
          reference: asked.reference,
          status: 'requires_payment',
          payUrl: `https://pay.example.test/${id}`,
          fee: feeSchedule(asked.amount ?? 0, currency),
        };
        payments.set(id, payment);
        answered = { code: 201, body: payment };
      }
      if (typeof idempotencyKey === 'string') {
        answers.set(idempotencyKey, answered);
      }
      if (provider.mode === 'opened-then-down') {
        return send(500, { message: 'unavailable' });
      }
      return send(answered.code, answered.body);
    }
    const match = /^\/accounts\/([^/]+)$/.exec(request.url ?? '');
    if (request.method === 'GET' && match) {
      const account = accounts.get(match[1]);
      return account === undefined ? send(404, { message: 'no such account' }) : send(200, account);
    }
    return send(404, { message: 'no such route' });
  }

  await new Promise<void>(resolveListening => server.listen(0, '127.0.0.1', resolveListening));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    accounts,
    payments,
    refunds,
    payouts,
    transactions,
    get mode() {
      return provider.mode;
    },
    set mode(value: ProviderMode) {
      provider.mode = value;
    },
    setStatus(id: string, status: string) {
      const account = accounts.get(id);
      if (account === undefined) throw new Error(`no account ${id}`);
      account.status = status;
    },
    close: () =>
      new Promise<void>(resolveClosed => {
        server.closeAllConnections();
        server.close(() => resolveClosed());
      }),
  };
}
