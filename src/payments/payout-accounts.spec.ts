import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication, Application } from '../app';
import { FakeProvider, startFakeProvider } from './fake-provider';

const PASSWORD = 'correct horse';
const KEY = 'sk_test_key';
const PAYMENT_ENV = ['PAYMENT_PROVIDER_URL', 'PAYMENT_PROVIDER_KEY', 'PAYMENT_WEBHOOK_SECRET'] as const;

interface Account {
  id: string;
  token: string;
}

interface PayoutAccountBody {
  id: string;
  status: string;
  onboardingUrl: string;
}

let directory: string;
const started: Application[] = [];
const providers: FakeProvider[] = [];
const savedEnvironment: Record<string, string | undefined> = {};

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-payouts-'));
  // The tests say which provider a server has; a value left in the environment would change that.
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

async function providerAt(): Promise<FakeProvider> {
  const provider = await startFakeProvider(KEY);
  providers.push(provider);
  return provider;
}

async function start(options: { paymentProviderUrl?: string; paymentProviderKey?: string } = {}): Promise<Application> {
  const app = await createApplication({ databasePath: databasePath(), ...options });
  await app.start(0);
  started.push(app);
  return app;
}

/** A server with the provider given, opened on the same database file each time it is started. */
const withProvider = (provider: FakeProvider) => ({ paymentProviderUrl: provider.url, paymentProviderKey: KEY });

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

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);

/** The requests the provider received for its account route, by method. */
const accountRequests = (provider: FakeProvider, method: string) =>
  provider.requests.filter(request => request.method === method && request.path === '/accounts');

describe('opening a payout account', () => {
  it('opens the host’s account at the provider and answers it: its id, pending, and the onboarding address as given', async () => {
    const provider = await providerAt();
    const app = await start(withProvider(provider));
    const owner = await host(app);

    const opened = await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token);

    expect(opened.status).toBe(201);
    expect(await opened.json()).toEqual({
      id: 'acct_1',
      status: 'pending',
      onboardingUrl: 'https://onboarding.example.test/acct_1',
    });
    const [request] = accountRequests(provider, 'POST');
    expect(request.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(request.headers['idempotency-key']).toBe(`payout-account:${owner.id}`);
    expect(request.body).toEqual({ reference: owner.id });
  });

  it('gives the same account when asked again, and opens no second one', async () => {
    const provider = await providerAt();
    const app = await start(withProvider(provider));
    const owner = await host(app);
    const first = (await (
      await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token)
    ).json()) as PayoutAccountBody;

    const again = await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token);

    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(first);
    expect(accountRequests(provider, 'POST')).toHaveLength(1);
    expect(provider.accounts.size).toBe(1);
  });

  it('is read back by the host who opened it: 404 until then, then the same account', async () => {
    const provider = await providerAt();
    const app = await start(withProvider(provider));
    const owner = await host(app);

    expect((await send(app, 'GET', '/hosts/me/payout-account', undefined, owner.token)).status).toBe(404);
    const opened = (await (
      await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token)
    ).json()) as PayoutAccountBody;

    const read = await send(app, 'GET', '/hosts/me/payout-account', undefined, owner.token);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual(opened);
  });

  it('gives each host an account of its own, and one host never reads another’s', async () => {
    const provider = await providerAt();
    const app = await start(withProvider(provider));
    const first = await host(app, 'first@example.com');
    const second = await host(app, 'second@example.com');
    const opened = (await (
      await send(app, 'POST', '/hosts/me/payout-account', undefined, first.token)
    ).json()) as PayoutAccountBody;

    const secondAccount = (await (
      await send(app, 'POST', '/hosts/me/payout-account', undefined, second.token)
    ).json()) as PayoutAccountBody;

    expect(secondAccount.id).not.toBe(opened.id);
    expect(provider.accounts.size).toBe(2);
    const firstRead = await (await send(app, 'GET', '/hosts/me/payout-account', undefined, first.token)).json();
    expect(firstRead).toEqual(opened);
    const secondRead = await (await send(app, 'GET', '/hosts/me/payout-account', undefined, second.token)).json();
    expect(secondRead).toEqual(secondAccount);
  });

  it('refuses an account that is not a host: 403 to open and to read it, and 401 without a sign-in', async () => {
    const provider = await providerAt();
    const app = await start(withProvider(provider));
    const traveller = await account(app, 'traveller@example.com', ['traveller']);

    expect((await send(app, 'POST', '/hosts/me/payout-account', undefined, traveller.token)).status).toBe(403);
    expect((await send(app, 'GET', '/hosts/me/payout-account', undefined, traveller.token)).status).toBe(403);
    expect((await send(app, 'POST', '/hosts/me/payout-account')).status).toBe(401);
    expect((await send(app, 'GET', '/hosts/me/payout-account')).status).toBe(401);
    expect(provider.requests).toEqual([]);
  });

  it('two requests made at once open one account at the provider and keep one for the host', async () => {
    const provider = await providerAt();
    const app = await start(withProvider(provider));
    const owner = await host(app);

    const [a, b] = await Promise.all([
      send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token),
      send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token),
    ]);

    expect([a.status, b.status].sort()).toEqual([200, 201]);
    const [bodyA, bodyB] = (await Promise.all([a.json(), b.json()])) as PayoutAccountBody[];
    expect(bodyA).toEqual(bodyB);
    expect(provider.accounts.size).toBe(1);
  });

  it('a refusal by the provider stores nothing, and a later request opens the account', async () => {
    const provider = await providerAt();
    const app = await start(withProvider(provider));
    const owner = await host(app);

    provider.mode = 'down';
    const refused = await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token);
    expect(refused.status).toBe(503);
    expect(await refused.json()).toEqual({ message: 'the payment provider did not answer, try again' });
    expect((await send(app, 'GET', '/hosts/me/payout-account', undefined, owner.token)).status).toBe(404);

    provider.mode = 'ok';
    expect((await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token)).status).toBe(201);
  });

  it('an answer that is not an account is refused and stores nothing', async () => {
    const provider = await providerAt();
    const app = await start(withProvider(provider));
    const owner = await host(app);

    provider.mode = 'malformed';
    expect((await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token)).status).toBe(503);
    expect((await send(app, 'GET', '/hosts/me/payout-account', undefined, owner.token)).status).toBe(404);
  });

  it('an account the provider opened but did not confirm is the one opened on the retry: the same key is sent again', async () => {
    const provider = await providerAt();
    const app = await start(withProvider(provider));
    const owner = await host(app);

    provider.mode = 'opened-then-down';
    expect((await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token)).status).toBe(503);
    provider.mode = 'ok';
    const retried = await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token);

    expect(retried.status).toBe(201);
    expect(((await retried.json()) as PayoutAccountBody).id).toBe('acct_1');
    expect(provider.accounts.size).toBe(1);
    const keys = accountRequests(provider, 'POST').map(request => request.headers['idempotency-key']);
    expect(keys).toEqual([`payout-account:${owner.id}`, `payout-account:${owner.id}`]);
  });

  it('keeps the account across a restart: the same account is answered, and the provider is not asked again', async () => {
    const provider = await providerAt();
    const first = await start(withProvider(provider));
    const owner = await host(first);
    const opened = (await (
      await send(first, 'POST', '/hosts/me/payout-account', undefined, owner.token)
    ).json()) as PayoutAccountBody;
    await first.stop();
    started.splice(started.indexOf(first), 1);

    const second = await start(withProvider(provider));
    const again = await send(second, 'POST', '/hosts/me/payout-account', undefined, owner.token);

    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(opened);
    expect(accountRequests(provider, 'POST')).toHaveLength(1);
  });

  it('without a provider the server starts: opening is refused, reading answers 404, and the rest still works', async () => {
    const app = await start();
    const owner = await host(app);

    const opened = await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token);
    expect(opened.status).toBe(503);
    expect(await opened.json()).toEqual({ message: 'payments are not set up on this server' });
    expect((await send(app, 'GET', '/hosts/me/payout-account', undefined, owner.token)).status).toBe(404);
    expect((await send(app, 'GET', '/favourites', undefined, owner.token)).status).toBe(200);
  });

  it('takes the provider from the environment when no option is given', async () => {
    const provider = await providerAt();
    process.env.PAYMENT_PROVIDER_URL = provider.url;
    process.env.PAYMENT_PROVIDER_KEY = KEY;
    const app = await start();
    const owner = await host(app);

    expect((await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token)).status).toBe(201);
    expect(provider.accounts.size).toBe(1);
  });

  it('refuses a provider address that is not http or https when the application starts', async () => {
    for (const paymentProviderUrl of ['not a url', 'ftp://example.com/accounts']) {
      await expect(
        createApplication({ databasePath: databasePath(), paymentProviderUrl, paymentProviderKey: KEY }),
      ).rejects.toThrow('PAYMENT_PROVIDER_URL is an http or https address');
    }
  });

  it('refuses a provider address given without its key when the application starts', async () => {
    await expect(
      createApplication({ databasePath: databasePath(), paymentProviderUrl: 'https://provider.example.test' }),
    ).rejects.toThrow('PAYMENT_PROVIDER_KEY is needed with PAYMENT_PROVIDER_URL');
  });
});
