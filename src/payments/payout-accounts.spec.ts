import { createHmac, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Application, createApplication } from '../app';
import { paymentProviderFromEnvironment } from './provider';

interface Reply {
  status: number;
  // The bodies are read loosely here: each test checks the shape it asserts on.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

const PROVIDER_KEY = 'sk_test_provider';
const SECRET = 'whsec_test_secret';
const PASSWORD = 'correct horse battery';

interface SentRequest {
  method: string | undefined;
  path: string | undefined;
  authorization: string | undefined;
  idempotencyKey: string | undefined;
  body: Record<string, unknown>;
}

/**
 * A stand-in payment provider, on a local port. It opens accounts as the provider's API describes, and answers a repeated
 * `Idempotency-Key` with its first answer. `loseNextAnswer` opens an account but fails the request, as a provider that
 * crashed after acting would; `failWith` fails every request with a status.
 */
class StandInProvider {
  readonly sent: SentRequest[] = [];
  loseNextAnswer = false;
  failWith: number | undefined;
  private readonly answers = new Map<string, { status: number; body: unknown }>();
  private opened = 0;
  private readonly server: Server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const body = raw === '' ? {} : (JSON.parse(raw) as Record<string, unknown>);
      const idempotencyKey = request.headers['idempotency-key'] as string | undefined;
      this.sent.push({
        method: request.method,
        path: request.url,
        authorization: request.headers.authorization as string | undefined,
        idempotencyKey,
        body,
      });
      if (this.failWith !== undefined) {
        response.writeHead(this.failWith).end();
        return;
      }
      let answer = idempotencyKey === undefined ? undefined : this.answers.get(idempotencyKey);
      if (answer === undefined) {
        const id = `acct_${++this.opened}`;
        answer = {
          status: 201,
          body: {
            id,
            reference: body.reference,
            status: 'pending',
            onboardingUrl: `https://provider.test/onboard/${id}?session=onboard-${id}`,
          },
        };
        if (idempotencyKey !== undefined) {
          this.answers.set(idempotencyKey, answer);
        }
      }
      if (this.loseNextAnswer) {
        this.loseNextAnswer = false;
        response.writeHead(500).end();
        return;
      }
      response.writeHead(answer.status, { 'content-type': 'application/json' }).end(JSON.stringify(answer.body));
    });
  });
  url = '';

  async listen(): Promise<void> {
    await new Promise<void>(resolve => this.server.listen(0, '127.0.0.1', resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>(resolve => this.server.close(() => resolve()));
  }

  /** The requests the provider was sent to open accounts. */
  opens(): SentRequest[] {
    return this.sent.filter(request => request.path === '/accounts');
  }
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** A webhook event as the provider sends it: its type, its creation time in unix seconds, and its data. */
function event(type: string, data: unknown, created: number = nowSeconds()): string {
  return JSON.stringify({ id: `evt_${randomUUID()}`, type, created, data });
}

/** The `Provider-Signature` header for `body`, signed with `secret` at time `at`. */
function signature(
  body: string,
  { secret = SECRET, at = nowSeconds() }: { secret?: string; at?: number } = {},
): string {
  const hex = createHmac('sha256', secret).update(`${at}.${body}`).digest('hex');
  return `t=${at},v1=${hex}`;
}

describe("a host's payout account", () => {
  let folder: string;
  let databasePath: string;
  let provider: StandInProvider;
  let app: Application | undefined;

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-payouts-'));
    databasePath = join(folder, 'openstay.db');
    provider = new StandInProvider();
    await provider.listen();
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    await provider.close();
    rmSync(folder, { recursive: true, force: true });
  });

  /** Starts the application on the test's database, with the stand-in provider unless `options` says otherwise. */
  async function start(
    options: { paymentProviderUrl?: string; paymentWebhookSecret?: string } = {},
  ): Promise<Application> {
    app = await createApplication({
      databasePath,
      notifyUrl: '',
      paymentProviderUrl: provider.url,
      paymentProviderKey: PROVIDER_KEY,
      paymentWebhookSecret: SECRET,
      ...options,
    });
    await app.start(0);
    return app;
  }

  /** Stops the application as a restart would, and starts it again on the same database. */
  async function restart(options: { paymentProviderUrl?: string; paymentWebhookSecret?: string } = {}) {
    await app?.stop();
    return start(options);
  }

  async function request(
    method: string,
    path: string,
    { body, token }: { body?: unknown; token?: string } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  async function signUp(email: string, roles: string[]): Promise<{ id: string; token: string }> {
    const created = await request('POST', '/accounts', { body: { email, password: PASSWORD, roles } });
    const login = await request('POST', '/accounts/login', { body: { email, password: PASSWORD } });
    return { id: created.body.id as string, token: login.body.token as string };
  }

  it('opens the account with the provider, and gives its onboarding link as the provider gave it', async () => {
    await start();
    const host = await signUp('host@example.com', ['host']);

    const reply = await request('POST', '/hosts/me/payout-account', { token: host.token });

    expect(reply.status).toBe(201);
    expect(reply.body).toEqual({
      id: 'acct_1',
      status: 'pending',
      onboardingUrl: 'https://provider.test/onboard/acct_1?session=onboard-acct_1',
    });
    const [opened] = provider.opens();
    expect(opened).toEqual({
      method: 'POST',
      path: '/accounts',
      authorization: `Bearer ${PROVIDER_KEY}`,
      idempotencyKey: `payout-account:${host.id}`,
      body: { reference: host.id },
    });
  });

  it('gives the account already open when asked again, and opens no second one', async () => {
    await start();
    const host = await signUp('host@example.com', ['host']);

    const first = await request('POST', '/hosts/me/payout-account', { token: host.token });
    const second = await request('POST', '/hosts/me/payout-account', { token: host.token });

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(provider.opens()).toHaveLength(1);
  });

  it('reads the account the host has, and 404 while the host has none, without asking the provider', async () => {
    await start();
    const host = await signUp('host@example.com', ['host']);

    expect((await request('GET', '/hosts/me/payout-account', { token: host.token })).status).toBe(404);

    const opened = await request('POST', '/hosts/me/payout-account', { token: host.token });
    const read = await request('GET', '/hosts/me/payout-account', { token: host.token });

    expect(read.status).toBe(200);
    expect(read.body).toEqual(opened.body);
    expect(read.body.status).toBe('pending');
    // Only the provider's webhooks change a status: reading one never asks the provider for it.
    expect(provider.sent).toHaveLength(1);
  });

  it('refuses an account that is not a host, to open one or to read one', async () => {
    await start();
    const traveller = await signUp('guest@example.com', ['traveller']);

    expect((await request('POST', '/hosts/me/payout-account', { token: traveller.token })).status).toBe(403);
    expect((await request('GET', '/hosts/me/payout-account', { token: traveller.token })).status).toBe(403);
    expect(provider.sent).toHaveLength(0);
  });

  it('refuses a request that is not signed in', async () => {
    await start();

    expect((await request('POST', '/hosts/me/payout-account')).status).toBe(401);
    expect((await request('GET', '/hosts/me/payout-account')).status).toBe(401);
  });

  it('is refused on a server with no provider, and a host keeps reading the account already open', async () => {
    await start();
    const opened = await signUp('host@example.com', ['host']);
    const late = await signUp('late@example.com', ['host']);
    const before = await request('POST', '/hosts/me/payout-account', { token: opened.token });

    await restart({ paymentProviderUrl: '' });

    const refused = await request('POST', '/hosts/me/payout-account', { token: late.token });
    expect(refused.status).toBe(503);
    expect((await request('GET', '/hosts/me/payout-account', { token: late.token })).status).toBe(404);

    expect(await request('POST', '/hosts/me/payout-account', { token: opened.token })).toEqual({
      status: 200,
      body: before.body,
    });
    expect(await request('GET', '/hosts/me/payout-account', { token: opened.token })).toEqual({
      status: 200,
      body: before.body,
    });
    expect(provider.opens()).toHaveLength(1);
  });

  it('keeps nothing when the provider fails, and a retry gets the account the provider already opened', async () => {
    await start();
    const host = await signUp('host@example.com', ['host']);
    provider.loseNextAnswer = true;

    const failed = await request('POST', '/hosts/me/payout-account', { token: host.token });
    expect(failed.status).toBe(502);
    expect((await request('GET', '/hosts/me/payout-account', { token: host.token })).status).toBe(404);

    const retried = await request('POST', '/hosts/me/payout-account', { token: host.token });
    expect(retried.status).toBe(201);
    expect(retried.body.id).toBe('acct_1');
    // Both attempts carried the host's key, so the provider opened one account for them.
    const keys = provider.opens().map(opened => opened.idempotencyKey);
    expect(keys).toEqual([`payout-account:${host.id}`, `payout-account:${host.id}`]);
  });

  it('answers 502 while the provider is down, and keeps nothing', async () => {
    await start();
    const host = await signUp('host@example.com', ['host']);
    provider.failWith = 500;

    expect((await request('POST', '/hosts/me/payout-account', { token: host.token })).status).toBe(502);
    expect((await request('GET', '/hosts/me/payout-account', { token: host.token })).status).toBe(404);
  });

  it('opens one account for two requests at once, and both read it', async () => {
    await start();
    const host = await signUp('host@example.com', ['host']);

    const [first, second] = await Promise.all([
      request('POST', '/hosts/me/payout-account', { token: host.token }),
      request('POST', '/hosts/me/payout-account', { token: host.token }),
    ]);

    expect([first.status, second.status].sort()).toEqual([200, 201]);
    expect(second.body).toEqual(first.body);
    const rows = new DatabaseSync(databasePath);
    const count = rows.prepare('SELECT COUNT(*) AS count FROM payout_accounts').get() as { count: number };
    rows.close();
    expect(count.count).toBe(1);
  });

  it('keeps the account across a restart, still pending', async () => {
    await start();
    const host = await signUp('host@example.com', ['host']);
    const opened = await request('POST', '/hosts/me/payout-account', { token: host.token });

    await restart();

    expect(await request('GET', '/hosts/me/payout-account', { token: host.token })).toEqual({
      status: 200,
      body: opened.body,
    });
  });
});

describe('the payment provider settings', () => {
  it('has no provider when no URL is set, even if a key is', () => {
    expect(paymentProviderFromEnvironment(undefined, undefined)).toBeUndefined();
    expect(paymentProviderFromEnvironment('  ', 'key')).toBeUndefined();
  });

  it('has a provider when a URL and a key are set', () => {
    expect(paymentProviderFromEnvironment('https://pay.example.test/', 'key')).toBeDefined();
  });

  it('stops the application from starting on a URL that is not http or https', () => {
    expect(() => paymentProviderFromEnvironment('ftp://pay.example.test', 'key')).toThrow(
      'PAYMENT_PROVIDER_URL must be an http or https URL',
    );
    expect(() => paymentProviderFromEnvironment('not a url', 'key')).toThrow(
      'PAYMENT_PROVIDER_URL must be an http or https URL',
    );
  });

  it('stops the application from starting on a URL with no key', () => {
    expect(() => paymentProviderFromEnvironment('https://pay.example.test', ' ')).toThrow(
      'PAYMENT_PROVIDER_KEY is required when PAYMENT_PROVIDER_URL is set',
    );
  });
});

describe("the payment provider's webhooks", () => {
  let folder: string;
  let databasePath: string;
  let provider: StandInProvider;
  let app: Application | undefined;

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-webhooks-'));
    databasePath = join(folder, 'openstay.db');
    provider = new StandInProvider();
    await provider.listen();
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    await provider.close();
    rmSync(folder, { recursive: true, force: true });
  });

  async function start(
    options: { paymentProviderUrl?: string; paymentWebhookSecret?: string } = {},
  ): Promise<Application> {
    app = await createApplication({
      databasePath,
      notifyUrl: '',
      paymentProviderUrl: provider.url,
      paymentProviderKey: PROVIDER_KEY,
      paymentWebhookSecret: SECRET,
      ...options,
    });
    await app.start(0);
    return app;
  }

  async function restart(options: { paymentProviderUrl?: string; paymentWebhookSecret?: string } = {}) {
    await app?.stop();
    return start(options);
  }

  /** Sends a webhook body as given, with `header` as its Provider-Signature (none when undefined). */
  async function deliver(body: string, header: string | undefined): Promise<Reply> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (header !== undefined) {
      headers['provider-signature'] = header;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers,
      body,
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  /** Sends a webhook body signed the way the provider signs them, unless `options` say otherwise. */
  function send(body: string, options: { secret?: string; at?: number } = {}): Promise<Reply> {
    return deliver(body, signature(body, options));
  }

  async function request(method: string, path: string, token?: string): Promise<Reply> {
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  /** A host with a payout account open, and the account as the host reads it. */
  async function hostWithAccount(): Promise<{ token: string; account: { id: string; status: string } }> {
    await start();
    const email = `host-${randomUUID()}@example.com`;
    await fetch(`${app!.address}/${app!.apiPrefix}/accounts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: PASSWORD, roles: ['host'] }),
    });
    const login = await fetch(`${app!.address}/${app!.apiPrefix}/accounts/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    const { token } = (await login.json()) as { token: string };
    const opened = await request('POST', '/hosts/me/payout-account', token);
    return { token, account: opened.body };
  }

  it('enables the account the provider says is enabled, and disables one it says is disabled', async () => {
    const { token, account } = await hostWithAccount();

    const enabled = await send(event('account.updated', { id: account.id, status: 'enabled' }));
    expect(enabled).toEqual({ status: 200, body: { received: true } });
    expect((await request('GET', '/hosts/me/payout-account', token)).body.status).toBe('enabled');

    const disabled = await send(event('account.updated', { id: account.id, status: 'disabled' }, nowSeconds() + 1));
    expect(disabled.status).toBe(200);
    expect((await request('GET', '/hosts/me/payout-account', token)).body.status).toBe('disabled');
  });

  it('keeps the onboarding link the provider gave when a status changes', async () => {
    const { token, account } = await hostWithAccount();
    const before = await request('GET', '/hosts/me/payout-account', token);

    await send(event('account.updated', { id: account.id, status: 'enabled' }));

    expect((await request('GET', '/hosts/me/payout-account', token)).body).toEqual({
      ...before.body,
      status: 'enabled',
    });
  });

  it('changes nothing for a webhook signed with another secret, or for a body other than the one signed', async () => {
    const { token, account } = await hostWithAccount();
    const body = event('account.updated', { id: account.id, status: 'enabled' });

    expect((await send(body, { secret: 'whsec_someone_else' })).status).toBe(400);
    expect((await deliver(body.replace('enabled', 'disabled'), signature(body))).status).toBe(400);

    expect((await request('GET', '/hosts/me/payout-account', token)).body.status).toBe('pending');
  });

  it('refuses a webhook with no signature, or a signature that does not parse', async () => {
    const { token, account } = await hostWithAccount();
    const body = event('account.updated', { id: account.id, status: 'enabled' });

    expect((await deliver(body, undefined)).status).toBe(400);
    expect((await deliver(body, 'v1=abc')).status).toBe(400);
    expect((await deliver(body, `t=${nowSeconds()}`)).status).toBe(400);
    expect((await deliver(body, `t=${nowSeconds()},v1=zz`)).status).toBe(400);

    expect((await request('GET', '/hosts/me/payout-account', token)).body.status).toBe('pending');
  });

  it('refuses a webhook more than five minutes old, or more than five minutes ahead, and accepts one four minutes old', async () => {
    const { account } = await hostWithAccount();
    const update = () => event('account.updated', { id: account.id, status: 'enabled' });

    expect((await send(update(), { at: nowSeconds() - 301 })).status).toBe(400);
    expect((await send(update(), { at: nowSeconds() + 301 })).status).toBe(400);
    expect((await send(update(), { at: nowSeconds() - 240 })).status).toBe(200);
  });

  it('refuses every webhook on a server with no webhook secret', async () => {
    const { token, account } = await hostWithAccount();
    await restart({ paymentWebhookSecret: '' });

    const body = event('account.updated', { id: account.id, status: 'enabled' });
    expect((await send(body)).status).toBe(400);
    expect((await send(body, { secret: '' })).status).toBe(400);

    expect((await request('GET', '/hosts/me/payout-account', token)).body.status).toBe('pending');
  });

  it('refuses a signed body that is not a webhook event', async () => {
    await hostWithAccount();

    expect((await send('{not json')).status).toBe(400);
    expect((await send('[]')).status).toBe(400);
    expect((await send(JSON.stringify({ id: 'evt_1', type: 'account.updated', data: {} }))).status).toBe(400);
    expect((await send(JSON.stringify({ id: 'evt_1', type: 'account.updated', created: 1 }))).status).toBe(400);
  });

  it('answers 2xx to an event it does not act on, and changes nothing', async () => {
    const { token, account } = await hostWithAccount();

    expect((await send(event('payment.succeeded', { id: 'pay_1', amount: 1000, fee: 30 }))).status).toBe(200);
    expect((await send(event('account.updated', { id: 'acct_unknown', status: 'enabled' }))).status).toBe(200);
    expect((await send(event('account.updated', { id: account.id, status: 'frozen' }))).status).toBe(200);
    expect((await send(event('account.updated', { status: 'enabled' }))).status).toBe(200);

    expect((await request('GET', '/hosts/me/payout-account', token)).body.status).toBe('pending');
  });

  it('ignores an event created before the one that last set the status, and accepts the same event again', async () => {
    const { token, account } = await hostWithAccount();
    const now = nowSeconds();

    await send(event('account.updated', { id: account.id, status: 'enabled' }, now));
    // A disable created before the enable, delivered late, does not undo it.
    await send(event('account.updated', { id: account.id, status: 'disabled' }, now - 60));
    expect((await request('GET', '/hosts/me/payout-account', token)).body.status).toBe('enabled');

    const again = event('account.updated', { id: account.id, status: 'enabled' }, now + 5);
    expect((await send(again)).status).toBe(200);
    expect((await send(again)).status).toBe(200);
    expect((await request('GET', '/hosts/me/payout-account', token)).body.status).toBe('enabled');
  });

  it('keeps acting on webhooks on a server with no provider, for the accounts already open', async () => {
    const { token, account } = await hostWithAccount();
    await restart({ paymentProviderUrl: '' });

    expect((await send(event('account.updated', { id: account.id, status: 'enabled' }))).status).toBe(200);
    expect((await request('GET', '/hosts/me/payout-account', token)).body.status).toBe('enabled');
  });
});
