import { createHmac } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/** Payout accounts: a host opens one with the provider (played here), and only the provider's webhook changes its status. */
describe('payout accounts', () => {
  let dir: string;
  let app: FastifyApplication | undefined;
  let provider: Server | undefined;
  const SECRET = 'whsec-e2e';

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-payout-e2e-'));
  });

  afterEach(async () => {
    await app?.stop();
    await new Promise(resolve => (provider ? provider.close(resolve) : resolve(undefined)));
    app = undefined;
    provider = undefined;
    rmSync(dir, { recursive: true, force: true });
    for (const name of ['DATABASE_URL', 'PAYMENT_PROVIDER_URL', 'PAYMENT_PROVIDER_KEY', 'PAYMENT_WEBHOOK_SECRET']) {
      delete process.env[name];
    }
  });

  /** A provider that opens an account per idempotency key and wants its bearer key. */
  const startProvider = async () => {
    const byKey = new Map<string, Record<string, unknown>>();
    const seen: Array<{ key?: string; authorization?: string; body: Record<string, unknown> }> = [];
    provider = createServer((request, response) => {
      let text = '';
      request.on('data', chunk => (text += chunk));
      request.on('end', () => {
        const key = request.headers['idempotency-key'] as string | undefined;
        const body = text ? JSON.parse(text) : {};
        seen.push({ key, authorization: request.headers.authorization, body });
        if (request.headers.authorization !== 'Bearer provider-key' || request.url !== '/accounts') {
          response.statusCode = 401;
          response.end();
          return;
        }
        let account = key ? byKey.get(key) : undefined;
        if (!account) {
          const id = `acct_${byKey.size + 1}`;
          account = {
            id,
            reference: body.reference,
            status: 'pending',
            onboardingUrl: `https://provider.test/onboarding/${id}`,
          };
          if (key) byKey.set(key, account);
        }
        response.statusCode = 201;
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify(account));
      });
    });
    await new Promise<void>(resolve => provider!.listen(0, resolve));
    const { port } = provider.address() as { port: number };
    return { url: `http://127.0.0.1:${port}`, seen };
  };

  const boot = async (providerUrl?: string) => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'payout-e2e-secret';
    process.env.PAYMENT_WEBHOOK_SECRET = SECRET;
    if (providerUrl) {
      process.env.PAYMENT_PROVIDER_URL = providerUrl;
      process.env.PAYMENT_PROVIDER_KEY = 'provider-key';
    }
    const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
    app = await createApplication({ logger: { info() {}, warn() {}, debug() {}, error() {} } });
    await app.start(0);
    return `${app.address}/${app.apiPrefix}`;
  };

  const call = async (api: string, method: string, path: string, body?: unknown, token?: string) => {
    const response = await fetch(`${api}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  };

  const tokenFor = async (api: string, email: string, roles: string[]) => {
    await call(api, 'POST', '/accounts', { email, password: 'a long password', roles });
    return (await call(api, 'POST', '/accounts/login', { email, password: 'a long password' })).body.token as string;
  };

  const webhook = async (
    api: string,
    event: unknown,
    options: { secret?: string; t?: number; header?: string } = {},
  ) => {
    const raw = JSON.stringify(event);
    const t = options.t ?? Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', options.secret ?? SECRET)
      .update(`${t}.${raw}`)
      .digest('hex');
    const response = await fetch(`${api}/payments/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(options.header !== undefined
          ? { 'provider-signature': options.header }
          : { 'provider-signature': `t=${t},v1=${signature}` }),
      },
      body: raw,
    });
    await response.text();
    return response.status;
  };

  const accountUpdated = (id: string, status: string, created = Math.floor(Date.now() / 1000)) => ({
    id: `evt_${status}_${created}`,
    type: 'account.updated',
    created,
    data: { id, reference: 'x', status },
  });

  it('opens one account per host, passes the onboarding url on, and is enabled and disabled only by the provider', async () => {
    const { url, seen } = await startProvider();
    const api = await boot(url);
    const host = await tokenFor(api, 'payout-host@example.test', ['host']);

    expect((await call(api, 'GET', '/hosts/me/payout-account', undefined, host)).status).toBe(404);

    const opened = await call(api, 'POST', '/hosts/me/payout-account', undefined, host);
    expect(opened.status).toBe(200);
    expect(opened.body).toEqual({
      id: expect.any(String),
      status: 'pending',
      onboardingUrl: expect.stringMatching(/^https:\/\/provider\.test\/onboarding\/acct_/),
    });
    const again = await call(api, 'POST', '/hosts/me/payout-account', undefined, host);
    expect(again.body).toEqual(opened.body);
    expect(seen).toHaveLength(1);
    expect(seen[0].body.reference).toEqual(expect.any(String));
    expect(seen[0].key).toBeTruthy();

    expect((await call(api, 'GET', '/hosts/me/payout-account', undefined, host)).body).toEqual(opened.body);

    const providerId = 'acct_1';
    expect(await webhook(api, accountUpdated(providerId, 'enabled', 1000))).toBe(200);
    expect((await call(api, 'GET', '/hosts/me/payout-account', undefined, host)).body.status).toBe('enabled');
    expect(await webhook(api, accountUpdated(providerId, 'disabled', 2000))).toBe(200);
    expect((await call(api, 'GET', '/hosts/me/payout-account', undefined, host)).body.status).toBe('disabled');
    // A retry of the older word changes nothing.
    expect(await webhook(api, accountUpdated(providerId, 'enabled', 1000))).toBe(200);
    expect((await call(api, 'GET', '/hosts/me/payout-account', undefined, host)).body.status).toBe('disabled');
  });

  it('keeps an account to its host, and refuses an account that is not a host', async () => {
    const { url } = await startProvider();
    const api = await boot(url);
    const host = await tokenFor(api, 'payout-host2@example.test', ['host']);
    const other = await tokenFor(api, 'payout-host3@example.test', ['host']);
    const traveller = await tokenFor(api, 'payout-traveller@example.test', ['traveller']);

    await call(api, 'POST', '/hosts/me/payout-account', undefined, host);
    expect((await call(api, 'GET', '/hosts/me/payout-account', undefined, other)).status).toBe(404);
    expect((await call(api, 'POST', '/hosts/me/payout-account', undefined, traveller)).status).toBe(403);
    expect((await call(api, 'GET', '/hosts/me/payout-account', undefined, traveller)).status).toBe(403);
    expect((await call(api, 'POST', '/hosts/me/payout-account')).status).toBe(401);
  });

  it('refuses a webhook whose signature is wrong, missing or old, and changes nothing', async () => {
    const { url } = await startProvider();
    const api = await boot(url);
    const host = await tokenFor(api, 'payout-host4@example.test', ['host']);
    await call(api, 'POST', '/hosts/me/payout-account', undefined, host);

    const event = accountUpdated('acct_1', 'enabled');
    expect(await webhook(api, event, { secret: 'another' })).toBe(400);
    expect(await webhook(api, event, { header: 'garbage' })).toBe(400);
    expect(await webhook(api, event, { t: Math.floor(Date.now() / 1000) - 301 })).toBe(400);
    const unsigned = await fetch(`${api}/payments/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(event),
    });
    expect(unsigned.status).toBe(400);
    expect((await call(api, 'GET', '/hosts/me/payout-account', undefined, host)).body.status).toBe('pending');
  });

  it('answers 2xx to a valid webhook it does not act on', async () => {
    const { url } = await startProvider();
    const api = await boot(url);

    expect(
      await webhook(api, { id: 'e1', type: 'payment.succeeded', created: 1, data: { id: 'pay_1', fee: 10 } }),
    ).toBe(200);
    expect(await webhook(api, accountUpdated('acct_unknown', 'enabled'))).toBe(200);
    expect(await webhook(api, { id: 'e2', type: 'account.updated', created: 1, data: null })).toBe(200);
  });

  it('starts without a provider, and refuses what needs it', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'payout-host5@example.test', ['host']);

    expect((await call(api, 'POST', '/hosts/me/payout-account', undefined, host)).status).toBe(503);
    expect((await call(api, 'GET', '/hosts/me/payout-account', undefined, host)).status).toBe(404);
    expect((await call(api, 'GET', '/listings/mine', undefined, host)).status).not.toBe(500);
  });
});
