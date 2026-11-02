import { createServer, Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * A day's reconciliation over the API: only an administrator (an email in ADMIN_EMAILS) reads it, and anyone else is refused with a
 * 403. The provider is played here, and its day of transactions is what the test says it is (docs/adr/0039-reconciliation-and-its-administrators.md).
 */
describe('the reconciliation over the API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];
  let provider: Server | undefined;
  let providerDay: Array<{ id: string; type: string; amount: number; reference: string; at: string }> = [];
  let providerStatus = 200;

  const startProvider = async () => {
    provider = createServer((request, response) => {
      const answer = (status: number, json: unknown) => {
        response.statusCode = status;
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify(json));
      };
      if (request.headers.authorization !== 'Bearer provider-key') return answer(401, {});
      if (request.url?.startsWith('/transactions')) {
        return providerStatus === 200 ? answer(200, providerDay) : answer(providerStatus, {});
      }
      response.statusCode = 404;
      response.end();
    });
    await new Promise<void>(resolve => provider!.listen(0, resolve));
    const { port } = provider.address() as { port: number };
    process.env.PAYMENT_PROVIDER_URL = `http://127.0.0.1:${port}`;
    process.env.PAYMENT_PROVIDER_KEY = 'provider-key';
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-reconciliation-e2e-'));
    providerDay = [];
    providerStatus = 200;
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    await new Promise(resolve => (provider ? provider.close(resolve) : resolve(undefined)));
    provider = undefined;
    rmSync(dir, { recursive: true, force: true });
    for (const name of ['DATABASE_URL', 'PAYMENT_PROVIDER_URL', 'PAYMENT_PROVIDER_KEY', 'ADMIN_EMAILS']) {
      delete process.env[name];
    }
  });

  const boot = async () => {
    await startProvider();
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'reconciliation-e2e-secret';
    process.env.ADMIN_EMAILS = 'ops@openstay.test, finance@openstay.test';
    const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
    const logger = { info() {}, warn() {}, debug() {}, error() {} };
    const app = await createApplication({ logger });
    await app.start(0);
    apps.push(app);
    return `${app.address}/${app.apiPrefix}`;
  };

  const call = async (api: string, method: string, path: string, token?: string) => {
    const response = await fetch(`${api}${path}`, {
      method,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  };

  const tokenFor = async (api: string, email: string, roles: string[]) => {
    await fetch(`${api}/accounts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: 'a long password', roles }),
    });
    const signedIn = await fetch(`${api}/accounts/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: 'a long password' }),
    });
    return ((await signedIn.json()) as { token: string }).token;
  };

  it('refuses anyone who is not an administrator, signed in or not, with a 403', async () => {
    const api = await boot();
    const traveller = await tokenFor(api, 'guest@openstay.test', ['traveller']);

    expect((await call(api, 'GET', '/admin/reconciliation?date=2026-03-01')).status).toBe(403);
    expect((await call(api, 'GET', '/admin/reconciliation?date=2026-03-01', traveller)).status).toBe(403);
  });

  it('answers an administrator the day as the provider says it, and what OpenStay has of it', async () => {
    const api = await boot();
    const admin = await tokenFor(api, 'ops@openstay.test', ['traveller']);
    providerDay = [{ id: 'ch_1', type: 'charge', amount: 10000, reference: 'b-unknown', at: '2026-03-01T10:00:00Z' }];

    const response = await call(api, 'GET', '/admin/reconciliation?date=2026-03-01', admin);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      date: '2026-03-01',
      matched: 0,
      mismatches: [{ type: 'charge', reference: 'b-unknown', provider: 10000, openstay: null }],
    });
  });

  it('answers an administrator with an empty day when neither side moved money', async () => {
    const api = await boot();
    const admin = await tokenFor(api, 'finance@openstay.test', ['traveller']);

    const response = await call(api, 'GET', '/admin/reconciliation?date=2026-03-02', admin);

    expect(response.body).toEqual({ date: '2026-03-02', matched: 0, mismatches: [] });
  });

  it('refuses a day that is not one with a 400, to an administrator', async () => {
    const api = await boot();
    const admin = await tokenFor(api, 'ops@openstay.test', ['traveller']);

    expect((await call(api, 'GET', '/admin/reconciliation?date=2026-02-30', admin)).status).toBe(400);
  });

  it('says the provider did not answer with a 503, and reconciles nothing', async () => {
    const api = await boot();
    const admin = await tokenFor(api, 'ops@openstay.test', ['traveller']);
    providerStatus = 500;

    expect((await call(api, 'GET', '/admin/reconciliation?date=2026-03-01', admin)).status).toBe(503);
  });
});
