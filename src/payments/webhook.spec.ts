import { testDatabaseUrl } from '../testing/test-database';
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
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

const PASSWORD = 'correct horse';
const SECRET = 'whsec_test';

/** The provider, as a test double: it opens every account as `acct_1`, pending, for the host it is asked for. */
async function startProvider(): Promise<{ url: string; close(): Promise<void> }> {
  const server: Server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      response.writeHead(201, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({
          id: 'acct_1',
          reference: JSON.parse(raw).reference,
          status: 'pending',
          onboardingUrl: 'https://onboarding.provider.example/acct_1',
        }),
      );
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('the provider double has no port');
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
}

/** The headers that sign `body` as the provider does: `t=<unix seconds>,v1=<HMAC-SHA256 of "<t>.<body>">`. */
function signed(body: string, secret = SECRET, timestamp = Math.floor(Date.now() / 1000)): Record<string, string> {
  const signature = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return { 'content-type': 'application/json', 'provider-signature': `t=${timestamp},v1=${signature}` };
}

let eventCount = 0;
const accountUpdated = (accountId: string, status: string): string =>
  JSON.stringify({
    id: `evt_account_${++eventCount}`,
    type: 'account.updated',
    created: Math.floor(Date.now() / 1000),
    data: { id: accountId, reference: 'host', status },
  });

describe('the payment provider webhook', () => {
  let app: Application;
  let provider: { url: string; close(): Promise<void> } | undefined;
  let host: Signed;

  /** Starts the application, with a provider and the webhook secret unless told otherwise, and opens the host's account. */
  async function setUp(options: { withSecret?: boolean; withProvider?: boolean } = {}): Promise<void> {
    const withProvider = options.withProvider ?? true;
    provider = withProvider ? await startProvider() : undefined;
    app = await createApplication({
      databaseUrl: await testDatabaseUrl(),
      paymentProviderUrl: provider?.url,
      paymentProviderKey: provider ? 'sk_test_provider' : undefined,
      paymentWebhookSecret: options.withSecret === false ? undefined : SECRET,
    });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);
    if (provider) {
      await send('POST', '/hosts/me/payout-account', undefined, host.token);
    }
  }

  afterEach(async () => {
    await app?.stop();
    await provider?.close();
    provider = undefined;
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

  /** Posts a raw body with headers to the webhook. */
  async function webhook(body: string, headers: Record<string, string>): Promise<Reply> {
    const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers,
      body,
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  }

  const statusOfPayout = async (): Promise<string> =>
    (await send('GET', '/hosts/me/payout-account', undefined, host.token)).body.status;

  it('moves an account to enabled when the provider says so, by a valid signature', async () => {
    await setUp();
    const body = accountUpdated('acct_1', 'enabled');

    expect((await webhook(body, signed(body))).status).toBe(204);
    expect(await statusOfPayout()).toBe('enabled');
  });

  it('refuses a webhook whose signature does not match, or is missing, and changes nothing', async () => {
    await setUp();
    const body = accountUpdated('acct_1', 'enabled');

    expect((await webhook(body, signed(body, 'whsec_wrong'))).status).toBe(400);
    expect((await webhook(body, { 'content-type': 'application/json' })).status).toBe(400);
    expect((await webhook(body, { ...signed(body), 'provider-signature': 'not a signature' })).status).toBe(400);
    expect(await statusOfPayout()).toBe('pending');
  });

  it('refuses a body changed after it was signed', async () => {
    await setUp();
    const headers = signed(accountUpdated('acct_1', 'pending'));

    expect((await webhook(accountUpdated('acct_1', 'enabled'), headers)).status).toBe(400);
    expect(await statusOfPayout()).toBe('pending');
  });

  it('refuses a webhook more than five minutes old, and accepts one four minutes old', async () => {
    await setUp();
    const body = accountUpdated('acct_1', 'enabled');
    const now = Math.floor(Date.now() / 1000);

    expect((await webhook(body, signed(body, SECRET, now - 301))).status).toBe(400);
    expect(await statusOfPayout()).toBe('pending');

    expect((await webhook(body, signed(body, SECRET, now - 240))).status).toBe(204);
    expect(await statusOfPayout()).toBe('enabled');
  });

  it('refuses every webhook on a server with no webhook secret', async () => {
    await setUp({ withSecret: false });
    const body = accountUpdated('acct_1', 'enabled');

    expect((await webhook(body, signed(body))).status).toBe(400);
    expect((await webhook(body, signed(body, ''))).status).toBe(400);
  });

  it('answers 2xx to a valid webhook it does not act on, and to one for an account it does not know', async () => {
    await setUp();
    const payment = JSON.stringify({
      id: 'evt_payment',
      type: 'payment.succeeded',
      created: Math.floor(Date.now() / 1000),
      data: { id: 'pay_1', amount: 12000, reference: 'booking_1', status: 'succeeded', fee: 300 },
    });
    expect((await webhook(payment, signed(payment))).status).toBe(204);
    const unknown = accountUpdated('acct_unknown', 'enabled');
    expect((await webhook(unknown, signed(unknown))).status).toBe(204);
    const unknownType = JSON.stringify({ id: 'evt_x', type: 'something.new', created: 1, data: {} });
    expect((await webhook(unknownType, signed(unknownType))).status).toBe(204);
    expect(await statusOfPayout()).toBe('pending');
  });

  it('does not move an account back to pending, which is where it starts', async () => {
    await setUp();
    const enabled = accountUpdated('acct_1', 'enabled');
    await webhook(enabled, signed(enabled));

    const pending = accountUpdated('acct_1', 'pending');
    expect((await webhook(pending, signed(pending))).status).toBe(204);
    expect(await statusOfPayout()).toBe('enabled');
  });

  it('does not undo an account enabled by a provider when its earlier enabling is delivered again', async () => {
    await setUp();
    const enabled = accountUpdated('acct_1', 'enabled');
    const disabled = accountUpdated('acct_1', 'disabled');

    expect((await webhook(enabled, signed(enabled))).status).toBe(204);
    expect((await webhook(disabled, signed(disabled))).status).toBe(204);
    expect((await webhook(enabled, signed(enabled))).status).toBe(204);
    expect(await statusOfPayout()).toBe('disabled');
  });

  it('refuses a webhook that names no event, whatever it says, and changes nothing', async () => {
    await setUp();
    const noId = JSON.stringify({ type: 'account.updated', data: { id: 'acct_1', status: 'enabled' } });
    const notAnEvent = JSON.stringify(['account.updated']);

    expect((await webhook(noId, signed(noId))).status).toBe(400);
    expect((await webhook(notAnEvent, signed(notAnEvent))).status).toBe(400);
    expect(await statusOfPayout()).toBe('pending');
  });

  it('refuses a valid signature on a body that is not JSON', async () => {
    await setUp();
    const body = 'not json';
    expect((await webhook(body, signed(body))).status).toBe(400);
  });

  it('is answered on a server with no provider, since it needs only the secret', async () => {
    await setUp({ withProvider: false });
    const body = accountUpdated('acct_1', 'enabled');
    expect((await webhook(body, signed(body))).status).toBe(204);
  });
});
