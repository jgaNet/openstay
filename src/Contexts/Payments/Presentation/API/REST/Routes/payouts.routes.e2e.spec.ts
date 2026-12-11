import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The payout accounts over HTTP, against a fake of the provider (docs/adr/0031): a host opens an account, the provider
 * answers it pending, and only its webhooks enable or disable it. The fake answers the same account to the same
 * Idempotency-Key, as the provider does.
 */
const PROVIDER_KEY = 'sk_test_payouts';
const WEBHOOK_SECRET = 'whsec_test_payouts';

let provider: Server;
let providerUrl: string;
let providerCalls: { path: string; authorization?: string; idempotencyKey?: string }[];
let accountsByKey: Map<string, unknown>;
let linksAsked = 0;

beforeAll(async () => {
  accountsByKey = new Map();
  providerCalls = [];
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const idempotencyKey = request.headers['idempotency-key'] as string | undefined;
      providerCalls.push({
        path: request.url ?? '',
        authorization: request.headers.authorization,
        idempotencyKey,
      });
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) {
        response.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"key"}');
        return;
      }
      const { reference } = JSON.parse(raw) as { reference: string };
      const key = idempotencyKey ?? reference;
      if (!accountsByKey.has(key)) {
        const id = `acct_${accountsByKey.size + 1}`;
        accountsByKey.set(key, {
          id,
          reference,
          status: 'pending',
          onboardingUrl: `https://provider.test/onboard/${id}`,
        });
      }
      // Each answer carries a new link, as a provider whose link serves once gives: the account is the same one.
      const account = accountsByKey.get(key) as { id: string };
      linksAsked += 1;
      const answer = { ...account, onboardingUrl: `https://provider.test/onboard/${account.id}/${linksAsked}` };
      response.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
    });
  });
  await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve));
  providerUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>(resolve => provider.close(() => resolve()));
});

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({
    paymentProviderUrl: providerUrl,
    paymentProviderKey: PROVIDER_KEY,
    paymentWebhookSecret: WEBHOOK_SECRET,
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const post = (path: string, body: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });

async function signUpAndSignIn(email: string, roles: string[]): Promise<string> {
  const accepted = await post('/accounts', { email, password: 'a-long-password', roles });
  const { operationId } = (await accepted.json()) as { operationId: string };
  expect((await followed(operationId)).status).toBe('SUCCESS');

  const login = await post('/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

/** Follows an operation to its outcome, as its caller does: a signed-in caller reads its own operations with its token. */
async function followed(
  operationId: string,
  token?: string,
  base = api,
): Promise<{ status: string; result?: unknown; error?: unknown }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${base}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as {
      status: string;
      result?: unknown;
      error?: unknown;
    };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function openAccount(token: string) {
  const accepted = await post('/hosts/me/payout-account', {}, token);
  expect(accepted.status).toBe(202);
  const { operationId } = (await accepted.json()) as { operationId: string };
  return followed(operationId, token);
}

/** The provider's account for the host opened last: the id the provider's webhooks name. */
function lastProviderAccount(): { id: string; onboardingUrl: string } {
  return [...accountsByKey.values()].at(-1) as { id: string; onboardingUrl: string };
}

const readAccount = (token: string) =>
  fetch(`${api}/hosts/me/payout-account`, { headers: { authorization: `Bearer ${token}` } });

/** A webhook as the provider sends it: its body as sent, and the signature the provider would put on it. */
function signed(event: unknown, { secret = WEBHOOK_SECRET, at = Math.floor(Date.now() / 1000) } = {}) {
  const raw = JSON.stringify(event);
  const v1 = createHmac('sha256', secret).update(`${at}.${raw}`).digest('hex');
  return { raw, header: `t=${at},v1=${v1}` };
}

const deliver = (raw: string, header?: string) =>
  fetch(`${api}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(header ? { 'provider-signature': header } : {}) },
    body: raw,
  });

const accountUpdated = (id: string, status: string, eventId = `evt_${id}_${status}`) => ({
  id: eventId,
  type: 'account.updated',
  created: 1,
  data: { id, reference: 'host', status },
});

describe('POST /v1/hosts/me/payout-account and GET /v1/hosts/me/payout-account', () => {
  it('refuses a caller who is not signed in, and a host with no account reads 404', async () => {
    const anonymous = await post('/hosts/me/payout-account', {});
    expect(anonymous.status).toBe(401);

    const token = await signUpAndSignIn('host.one@example.com', ['host']);
    expect((await readAccount(token)).status).toBe(404);
  });

  it('opens the host account pending, with the onboarding link the provider gave, and the same account again', async () => {
    const token = await signUpAndSignIn('host.two@example.com', ['host']);
    const accountsBefore = accountsByKey.size;

    const outcome = await openAccount(token);
    const provided = lastProviderAccount();
    expect(outcome).toMatchObject({
      status: 'SUCCESS',
      result: { id: expect.any(String), status: 'pending', onboardingUrl: expect.stringContaining(provided.id) },
    });

    const again = await openAccount(token);
    expect(again.result).toMatchObject({ id: (outcome.result as { id: string }).id, status: 'pending' });
    // One account was opened for this host, under its key: the second request found it.
    expect(accountsByKey.size).toBe(accountsBefore + 1);
    expect(
      new Set(
        providerCalls
          .filter(call => call.path === '/accounts')
          .slice(-2)
          .map(call => call.idempotencyKey),
      ).size,
    ).toBe(1);

    const read = await readAccount(token);
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ id: (outcome.result as { id: string }).id, status: 'pending' });
  });

  it("gives a pending account a new onboarding link at each read, the provider's serving once, and none once enabled", async () => {
    const token = await signUpAndSignIn('host.links@example.com', ['host']);
    const opened = (await openAccount(token)).result as { onboardingUrl: string };

    const first = (await (await readAccount(token)).json()) as { onboardingUrl: string };
    const second = (await (await readAccount(token)).json()) as { onboardingUrl: string };
    expect(new Set([opened.onboardingUrl, first.onboardingUrl, second.onboardingUrl]).size).toBe(3);

    const enabled = signed(accountUpdated(lastProviderAccount().id, 'enabled', 'evt_links_enabled'));
    expect((await deliver(enabled.raw, enabled.header)).status).toBe(200);
    const callsBefore = providerCalls.length;
    expect(await (await readAccount(token)).json()).toMatchObject({ status: 'enabled' });
    expect(providerCalls).toHaveLength(callsBefore);
  });

  it('answers the Payouts page a session: the provider over HTTP gives its onboarding link; none before the account is opened', async () => {
    const token = await signUpAndSignIn('host.session@example.com', ['host']);
    const readSession = () =>
      fetch(`${api}/hosts/me/payout-account/session`, { headers: { authorization: `Bearer ${token}` } });

    expect((await fetch(`${api}/hosts/me/payout-account/session`)).status).toBe(401);
    expect((await readSession()).status).toBe(404);

    await openAccount(token);
    const read = await readSession();
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({ kind: 'link', url: expect.stringContaining(lastProviderAccount().id) });
  });

  it('refuses an account that is not a host, reading or opening it', async () => {
    const traveller = await signUpAndSignIn('traveller@example.com', ['traveller']);

    expect((await readAccount(traveller)).status).toBe(403);
    const session = await fetch(`${api}/hosts/me/payout-account/session`, {
      headers: { authorization: `Bearer ${traveller}` },
    });
    expect(session.status).toBe(403);
    expect(await session.json()).toMatchObject({ error: 'NotAHost' });
    expect(await openAccount(traveller)).toMatchObject({ status: 'ERROR' });
  });
});

describe('POST /v1/payments/webhook', () => {
  it('refuses a body with no signature, a wrong one, or one older than five minutes, and changes nothing', async () => {
    const token = await signUpAndSignIn('host.three@example.com', ['host']);
    await openAccount(token);
    const event = accountUpdated(lastProviderAccount().id, 'enabled', 'evt_refused');

    const unsigned = await deliver(JSON.stringify(event));
    expect(unsigned.status).toBe(400);

    const wrong = signed(event, { secret: 'whsec_wrong' });
    expect((await deliver(wrong.raw, wrong.header)).status).toBe(400);

    const stale = signed(event, { at: Math.floor(Date.now() / 1000) - 301 });
    expect((await deliver(stale.raw, stale.header)).status).toBe(400);

    const read = await (await readAccount(token)).json();
    expect(read).toMatchObject({ status: 'pending' });
  });

  it('enables and disables the account on the provider word, once for each event, and ignores what it does not keep', async () => {
    const token = await signUpAndSignIn('host.four@example.com', ['host']);
    await openAccount(token);
    const providerId = lastProviderAccount().id;

    const enabled = signed(accountUpdated(providerId, 'enabled', 'evt_enabled'));
    expect((await deliver(enabled.raw, enabled.header)).status).toBe(200);
    expect(await (await readAccount(token)).json()).toMatchObject({ status: 'enabled' });

    // A redelivered event is answered again, and changes nothing.
    expect((await deliver(enabled.raw, enabled.header)).status).toBe(200);

    const disabled = signed(accountUpdated(providerId, 'disabled', 'evt_disabled'));
    expect((await deliver(disabled.raw, disabled.header)).status).toBe(200);
    expect(await (await readAccount(token)).json()).toMatchObject({ status: 'disabled' });

    const payment = signed({ id: 'evt_payment', type: 'payment.succeeded', created: 1, data: { id: 'pay_1' } });
    expect((await deliver(payment.raw, payment.header)).status).toBe(200);

    const unknown = signed(accountUpdated('acct_unknown', 'enabled', 'evt_unknown'));
    expect((await deliver(unknown.raw, unknown.header)).status).toBe(200);
  });
});

describe('without a payment provider', () => {
  it('starts, serves what needs no provider, and refuses opening an account', async () => {
    const plain = await createApplication({ paymentProviderUrl: undefined, paymentWebhookSecret: undefined });
    await plain.start(0);
    const base = `${plain.address}/${plain.apiPrefix}`;
    try {
      const signUp = await fetch(`${base}/accounts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'plain.host@example.com', password: 'a-long-password', roles: ['host'] }),
      });
      const { operationId: signedUp } = (await signUp.json()) as { operationId: string };
      expect((await followed(signedUp, undefined, base)).status).toBe('SUCCESS');

      const login = await fetch(`${base}/accounts/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'plain.host@example.com', password: 'a-long-password' }),
      });
      const { token } = (await login.json()) as { token: string };

      const accepted = await fetch(`${base}/hosts/me/payout-account`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
      });
      const { operationId } = (await accepted.json()) as { operationId: string };
      const outcome = await followed(operationId, token, base);
      expect(outcome.status).toBe('ERROR');
      expect(outcome.error).toBe('PaymentProviderNotConfigured');

      const read = await fetch(`${base}/hosts/me/payout-account`, { headers: { authorization: `Bearer ${token}` } });
      expect(read.status).toBe(404);

      const refused = signed(accountUpdated('acct_none', 'enabled'));
      const webhook = await fetch(`${base}/payments/webhook`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'provider-signature': refused.header },
        body: refused.raw,
      });
      expect(webhook.status).toBe(400);
    } finally {
      await plain.stop();
    }
  });
});
