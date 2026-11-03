import { testDatabaseUrl } from '../testing/test-database';
import { createHmac } from 'node:crypto';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import { Application, createApplication } from '../app';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
type Body = any;
interface Reply {
  status: number;
  body: Body;
}
interface Signed {
  id: string;
  token: string;
}
interface Sent {
  method: string | undefined;
  path: string | undefined;
  headers: IncomingHttpHeaders;
  body: Body;
}

const PASSWORD = 'correct horse';
const PROVIDER_KEY = 'sk_test_provider';

/**
 * The payment provider, as a test double. It opens an account for each request, and gives the same account back for a
 * request that carries an `Idempotency-Key` it has answered already. `failing` makes the next requests answer 500.
 */
interface Provider {
  url: string;
  readonly sent: Sent[];
  readonly accountsOpened: () => number;
  failing: number;
  close(): Promise<void>;
}

async function startProvider(): Promise<Provider> {
  const sent: Sent[] = [];
  const byKey = new Map<string, Body>();
  let opened = 0;
  const provider: Provider = {
    url: '',
    sent,
    accountsOpened: () => opened,
    failing: 0,
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
  const server: Server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const body = raw ? JSON.parse(raw) : undefined;
      sent.push({ method: request.method, path: request.url, headers: request.headers, body });
      const answer = (status: number, json: Body) => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(json));
      };
      if (provider.failing > 0) {
        provider.failing--;
        return answer(500, { error: 'oops' });
      }
      const key = request.headers['idempotency-key'];
      if (typeof key === 'string' && byKey.has(key)) {
        return answer(201, byKey.get(key));
      }
      opened++;
      const account = {
        id: `acct_${opened}`,
        reference: body.reference,
        status: 'pending',
        onboardingUrl: `https://onboarding.provider.example/acct_${opened}?session=abc`,
      };
      if (typeof key === 'string') {
        byKey.set(key, account);
      }
      return answer(201, account);
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('the provider double has no port');
  }
  provider.url = `http://127.0.0.1:${address.port}/`;
  return provider;
}

describe('payout accounts', () => {
  let app: Application;
  let provider: Provider;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;

  async function setUp(): Promise<void> {
    provider = await startProvider();
    app = await createApplication({
      databaseUrl: await testDatabaseUrl(),
      paymentProviderUrl: provider.url,
      paymentProviderKey: PROVIDER_KEY,
      paymentWebhookSecret: 'whsec_test',
    });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
  }

  afterEach(async () => {
    await app?.stop();
    await provider?.close();
  });

  async function send(method: string, path: string, body?: unknown, token?: string): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app.address}/${app.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  }

  async function signIn(email: string, roles: string[]): Promise<Signed> {
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, token: login.body.token };
  }

  /** The provider says an account changed status, by a signed webhook. */
  let eventCount = 0;
  async function providerSays(accountId: string, status: string): Promise<Reply> {
    const body = JSON.stringify({
      id: `evt_account_${++eventCount}`,
      type: 'account.updated',
      created: Math.floor(Date.now() / 1000),
      data: { id: accountId, status },
    });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', 'whsec_test').update(`${timestamp}.${body}`).digest('hex');
    const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'provider-signature': `t=${timestamp},v1=${signature}` },
      body,
    });
    return { status: response.status, body: undefined };
  }

  it('opens the host an account at the provider, with the host as its reference, and answers it with 201', async () => {
    await setUp();
    const opened = await send('POST', '/hosts/me/payout-account', undefined, host.token);

    expect(opened.status).toBe(201);
    expect(opened.body).toEqual({
      id: 'acct_1',
      status: 'pending',
      onboardingUrl: 'https://onboarding.provider.example/acct_1?session=abc',
    });
    expect(provider.sent).toHaveLength(1);
    const [request] = provider.sent;
    expect(request.method).toBe('POST');
    expect(request.path).toBe('/accounts');
    expect(request.headers.authorization).toBe(`Bearer ${PROVIDER_KEY}`);
    expect(request.headers['idempotency-key']).toBeTruthy();
    expect(request.body).toEqual({ reference: host.id });
  });

  it('gives back the same account when asked again, and does not open a second one', async () => {
    await setUp();
    const first = await send('POST', '/hosts/me/payout-account', undefined, host.token);
    const again = await send('POST', '/hosts/me/payout-account', undefined, host.token);

    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
    expect(provider.accountsOpened()).toBe(1);
  });

  it('opens one account when two requests from the same host come at once', async () => {
    await setUp();
    const [a, b] = await Promise.all([
      send('POST', '/hosts/me/payout-account', undefined, host.token),
      send('POST', '/hosts/me/payout-account', undefined, host.token),
    ]);

    expect(a.body.id).toBe(b.body.id);
    expect(provider.accountsOpened()).toBe(1);
    const read = await send('GET', '/hosts/me/payout-account', undefined, host.token);
    expect(read.body.id).toBe(a.body.id);
  });

  it('gives each host an account of their own', async () => {
    await setUp();
    const mine = await send('POST', '/hosts/me/payout-account', undefined, host.token);
    const theirs = await send('POST', '/hosts/me/payout-account', undefined, otherHost.token);

    expect(mine.body.id).not.toBe(theirs.body.id);
    expect(provider.sent.map(sent => sent.body.reference)).toEqual([host.id, otherHost.id]);
  });

  it('answers 404 to reading an account before the host has one, then the account it has', async () => {
    await setUp();
    const before = await send('GET', '/hosts/me/payout-account', undefined, host.token);
    expect(before.status).toBe(404);

    const opened = await send('POST', '/hosts/me/payout-account', undefined, host.token);
    const after = await send('GET', '/hosts/me/payout-account', undefined, host.token);
    expect(after.status).toBe(200);
    expect(after.body).toEqual(opened.body);
  });

  it('refuses an account to a traveller, who is not a host, for both opening and reading', async () => {
    await setUp();
    const opened = await send('POST', '/hosts/me/payout-account', undefined, traveller.token);
    const read = await send('GET', '/hosts/me/payout-account', undefined, traveller.token);

    expect(opened.status).toBe(403);
    expect(read.status).toBe(403);
    expect(provider.sent).toHaveLength(0);
  });

  it('asks for a bearer token to open or read an account', async () => {
    await setUp();
    expect((await send('POST', '/hosts/me/payout-account')).status).toBe(401);
    expect((await send('GET', '/hosts/me/payout-account')).status).toBe(401);
    expect(provider.sent).toHaveLength(0);
  });

  it('answers 502, and keeps nothing, when the provider fails, and opens the account once it answers', async () => {
    await setUp();
    provider.failing = 1;
    const failed = await send('POST', '/hosts/me/payout-account', undefined, host.token);
    expect(failed.status).toBe(502);
    expect((await send('GET', '/hosts/me/payout-account', undefined, host.token)).status).toBe(404);

    const opened = await send('POST', '/hosts/me/payout-account', undefined, host.token);
    expect(opened.status).toBe(201);
    expect(opened.body.id).toBe('acct_1');
  });

  it('answers 502 when the provider is not there at all', async () => {
    await setUp();
    await provider.close();
    const failed = await send('POST', '/hosts/me/payout-account', undefined, host.token);
    expect(failed.status).toBe(502);
    expect((await send('GET', '/hosts/me/payout-account', undefined, host.token)).status).toBe(404);
  });

  it('keeps the status pending until the provider says enabled, and changes it only as the provider says', async () => {
    await setUp();
    await send('POST', '/hosts/me/payout-account', undefined, host.token);
    expect((await send('GET', '/hosts/me/payout-account', undefined, host.token)).body.status).toBe('pending');

    expect((await providerSays('acct_1', 'enabled')).status).toBe(204);
    expect((await send('GET', '/hosts/me/payout-account', undefined, host.token)).body.status).toBe('enabled');

    // The host asking again does not change the status the provider gave.
    expect((await send('POST', '/hosts/me/payout-account', undefined, host.token)).body.status).toBe('enabled');

    await providerSays('acct_1', 'disabled');
    expect((await send('GET', '/hosts/me/payout-account', undefined, host.token)).body.status).toBe('disabled');
  });

  it('answers 503 to opening an account on a server with no provider, which still answers reads', async () => {
    await app?.stop();
    app = await createApplication({ databaseUrl: await testDatabaseUrl() });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);

    const opened = await send('POST', '/hosts/me/payout-account', undefined, host.token);
    expect(opened.status).toBe(503);
    expect((await send('GET', '/hosts/me/payout-account', undefined, host.token)).status).toBe(404);
    expect((await send('POST', '/accounts/login', { email: 'host@example.com', password: PASSWORD })).status).toBe(200);
  });
});
