import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication, Application } from '../app';
import { FakeProvider, startFakeProvider } from './fake-provider';

const PASSWORD = 'correct horse';
const KEY = 'sk_test_key';
const SECRET = 'whsec_test_secret';
const PAYMENT_ENV = ['PAYMENT_PROVIDER_URL', 'PAYMENT_PROVIDER_KEY', 'PAYMENT_WEBHOOK_SECRET'] as const;

interface Account {
  id: string;
  token: string;
}

let directory: string;
const started: Application[] = [];
const providers: FakeProvider[] = [];
const savedEnvironment: Record<string, string | undefined> = {};

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-webhooks-'));
  for (const name of PAYMENT_ENV) {
    savedEnvironment[name] = process.env[name];
    delete process.env[name];
  }
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  for (const provider of providers.splice(0)) {
    await provider.close();
  }
  for (const name of PAYMENT_ENV) {
    if (savedEnvironment[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnvironment[name];
  }
  rmSync(directory, { recursive: true, force: true });
});

const databasePath = () => join(directory, 'openstay.db');

async function start(
  options: { paymentProviderUrl?: string; paymentProviderKey?: string; paymentWebhookSecret?: string } = {},
): Promise<Application> {
  const app = await createApplication({ databasePath: databasePath(), ...options });
  await app.start(0);
  started.push(app);
  return app;
}

async function providerAt(): Promise<FakeProvider> {
  const provider = await startFakeProvider(KEY);
  providers.push(provider);
  return provider;
}

function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return fetch(`${app.address}/${app.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function host(app: Application): Promise<Account> {
  const email = 'host@example.com';
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles: ['host'] });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** A webhook body as the provider sends it: an event of the type, about the data, created at the time given. */
function eventBody(type: string, data: object, created = nowSeconds()): string {
  return JSON.stringify({ id: `evt_${Math.random().toString(36).slice(2)}`, type, created, data });
}

/** The headers the provider sends with a body: its signature over `<t>.<body>`, keyed with the secret, at time `t`. */
function signed(body: string, { secret = SECRET, t = nowSeconds() }: { secret?: string; t?: number } = {}) {
  const signature = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${signature}` };
}

async function deliver(app: Application, body: string, headers: Record<string, string>): Promise<Response> {
  return fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, { method: 'POST', headers, body });
}

/** Opens the host's account at the provider, answering the account's id and status as the host sees them. */
async function openedAccount(app: Application, owner: Account): Promise<{ id: string; status: string }> {
  const opened = await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token);
  expect(opened.status).toBe(201);
  const { id, status } = (await opened.json()) as { id: string; status: string };
  return { id, status };
}

async function statusOf(app: Application, owner: Account): Promise<string> {
  const read = await send(app, 'GET', '/hosts/me/payout-account', undefined, owner.token);
  expect(read.status).toBe(200);
  return ((await read.json()) as { status: string }).status;
}

/** A started server with a provider, a webhook secret, and a host whose account is open and pending. */
async function serverWithPendingAccount() {
  const provider = await providerAt();
  const app = await start({ paymentProviderUrl: provider.url, paymentProviderKey: KEY, paymentWebhookSecret: SECRET });
  const owner = await host(app);
  const opened = await openedAccount(app, owner);
  return { provider, app, owner, accountId: opened.id };
}

describe('the provider’s account updates', () => {
  it('makes the account enabled, and then disabled, as the provider says', async () => {
    const { app, owner, accountId } = await serverWithPendingAccount();
    const t = nowSeconds();

    const enabled = eventBody('account.updated', { id: accountId, status: 'enabled' }, t);
    expect((await deliver(app, enabled, signed(enabled, { t }))).status).toBe(200);
    expect(await statusOf(app, owner)).toBe('enabled');

    const disabled = eventBody('account.updated', { id: accountId, status: 'disabled' }, t + 1);
    expect((await deliver(app, disabled, signed(disabled, { t: t + 1 }))).status).toBe(200);
    expect(await statusOf(app, owner)).toBe('disabled');
  });

  it('leaves the account pending until the provider says otherwise: opening again and other events change nothing', async () => {
    const { app, owner } = await serverWithPendingAccount();
    expect((await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token)).status).toBe(200);
    const payment = eventBody('payment.succeeded', { id: 'pay_1', amount: 12000, reference: 'b1', fee: 300 });
    expect((await deliver(app, payment, signed(payment))).status).toBe(200);

    expect(await statusOf(app, owner)).toBe('pending');
  });

  it('is answered 2xx and changes nothing for an account OpenStay does not hold', async () => {
    const { app, owner } = await serverWithPendingAccount();
    const stranger = eventBody('account.updated', { id: 'acct_unknown', status: 'enabled' });

    expect((await deliver(app, stranger, signed(stranger))).status).toBe(200);
    expect(await statusOf(app, owner)).toBe('pending');
  });

  it('is answered 2xx for each kind of event, and changes nothing for those OpenStay does not act on', async () => {
    const { app, owner } = await serverWithPendingAccount();
    const events = [
      eventBody('payment.requires_action', { id: 'pay_1', actionUrl: 'https://pay.example.test/1' }),
      eventBody('payment.failed', { id: 'pay_1', reason: 'declined' }),
      eventBody('refund.succeeded', { id: 'ref_1', payment: 'pay_1', amount: 100, status: 'succeeded' }),
      eventBody('payout.paid', { id: 'po_1', account: 'acct_1', amount: 100, reference: 'b1', status: 'paid' }),
      eventBody('dispute.created', { id: 'dsp_1', payment: 'pay_1', amount: 100 }),
      eventBody('thing.nobody_expects', { id: 'x' }),
    ];
    for (const event of events) {
      expect((await deliver(app, event, signed(event))).status).toBe(200);
    }
    expect(await statusOf(app, owner)).toBe('pending');
  });

  it('is answered 2xx again when the same event comes twice, and the status stays as the event set it', async () => {
    const { app, owner, accountId } = await serverWithPendingAccount();
    const t = nowSeconds();
    const enabled = eventBody('account.updated', { id: accountId, status: 'enabled' }, t);

    expect((await deliver(app, enabled, signed(enabled, { t }))).status).toBe(200);
    expect((await deliver(app, enabled, signed(enabled, { t }))).status).toBe(200);
    expect(await statusOf(app, owner)).toBe('enabled');
  });

  it('an event older than the one applied last does not change the status, so events out of order leave the newest', async () => {
    const { app, owner, accountId } = await serverWithPendingAccount();
    const t = nowSeconds();
    const enabled = eventBody('account.updated', { id: accountId, status: 'enabled' }, t + 10);
    const olderDisabled = eventBody('account.updated', { id: accountId, status: 'disabled' }, t);

    expect((await deliver(app, enabled, signed(enabled, { t }))).status).toBe(200);
    expect((await deliver(app, olderDisabled, signed(olderDisabled, { t }))).status).toBe(200);

    expect(await statusOf(app, owner)).toBe('enabled');
  });

  it('is refused (400) when its data does not name an account and a status, and changes nothing', async () => {
    const { app, owner, accountId } = await serverWithPendingAccount();
    const noStatus = eventBody('account.updated', { id: accountId });
    const badStatus = eventBody('account.updated', { id: accountId, status: 'approved' });

    expect((await deliver(app, noStatus, signed(noStatus))).status).toBe(400);
    expect((await deliver(app, badStatus, signed(badStatus))).status).toBe(400);
    expect(await statusOf(app, owner)).toBe('pending');
  });
});

describe('the signature on a webhook', () => {
  it('is refused (400) when it does not match the body, with the secret the provider used', async () => {
    const { app, owner, accountId } = await serverWithPendingAccount();
    const body = eventBody('account.updated', { id: accountId, status: 'enabled' });

    const refused = await deliver(app, body, signed(body, { secret: 'some other secret' }));

    expect(refused.status).toBe(400);
    expect(await statusOf(app, owner)).toBe('pending');
  });

  it('is refused (400) when the webhook has none, or it is malformed', async () => {
    const { app, owner, accountId } = await serverWithPendingAccount();
    const body = eventBody('account.updated', { id: accountId, status: 'enabled' });

    expect((await deliver(app, body, { 'content-type': 'application/json' })).status).toBe(400);
    expect(
      (await deliver(app, body, { 'content-type': 'application/json', 'provider-signature': 'garbage' })).status,
    ).toBe(400);
    expect(
      (await deliver(app, body, { 'content-type': 'application/json', 'provider-signature': `t=abc,v1=00` })).status,
    ).toBe(400);
    expect(await statusOf(app, owner)).toBe('pending');
  });

  it('is refused (400) when the body was changed after it was signed', async () => {
    const { app, owner, accountId } = await serverWithPendingAccount();
    const signedBody = eventBody('account.updated', { id: accountId, status: 'disabled' });
    const sentBody = signedBody.replace('disabled', 'enabled');

    expect((await deliver(app, sentBody, signed(signedBody))).status).toBe(400);
    expect(await statusOf(app, owner)).toBe('pending');
  });

  it('is refused (400) when the server has no webhook secret, whatever the webhook says', async () => {
    const provider = await providerAt();
    const app = await start({ paymentProviderUrl: provider.url, paymentProviderKey: KEY });
    const body = eventBody('payment.succeeded', { id: 'pay_1', amount: 100, fee: 3, reference: 'b' });

    expect((await deliver(app, body, signed(body))).status).toBe(400);
  });

  it('is refused (400) when it is more than five minutes old, and accepted when it is just under', async () => {
    const { app, owner, accountId } = await serverWithPendingAccount();
    const old = eventBody('account.updated', { id: accountId, status: 'enabled' });
    const tooOld = nowSeconds() - 301;
    expect((await deliver(app, old, signed(old, { t: tooOld }))).status).toBe(400);
    expect(await statusOf(app, owner)).toBe('pending');

    const justInTime = eventBody('account.updated', { id: accountId, status: 'enabled' });
    const t = nowSeconds() - 299;
    expect((await deliver(app, justInTime, signed(justInTime, { t }))).status).toBe(200);
    expect(await statusOf(app, owner)).toBe('enabled');
  });

  it('is refused (400) when the body is not JSON, or not a provider event, even when signed', async () => {
    const { app } = await serverWithPendingAccount();
    for (const body of ['not json', '{"type":"account.updated"}', '[]', '']) {
      expect((await deliver(app, body, signed(body))).status).toBe(400);
    }
  });

  it('is answered 2xx on a server without a provider, so its own webhooks are not refused for it', async () => {
    const app = await start({ paymentWebhookSecret: SECRET });
    const body = eventBody('payment.succeeded', { id: 'pay_1', amount: 100, fee: 3, reference: 'b' });

    expect((await deliver(app, body, signed(body))).status).toBe(200);
  });
});
