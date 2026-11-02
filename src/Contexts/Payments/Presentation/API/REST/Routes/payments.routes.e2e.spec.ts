import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * A host's payout account, over HTTP: opened with the provider once, read by its host alone, enabled or disabled only by a
 * webhook whose signature holds. The provider is a local server that keeps the accounts it opens, as the real one would.
 */
const SECRET = 'whsec_test';
let app: FastifyApplication;
let api: string;
let provider: Server;
const opened: { reference: string; key: string | undefined; authorization: string | undefined }[] = [];
const byKey = new Map<string, unknown>();

beforeAll(async () => {
  provider = createServer((request, response) => {
    let data = '';
    request.on('data', chunk => (data += chunk));
    request.on('end', () => {
      const key = request.headers['idempotency-key'] as string | undefined;
      const { reference } = JSON.parse(data);
      if (key && byKey.has(key)) {
        response.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify(byKey.get(key)));
        return;
      }
      opened.push({ reference, key, authorization: request.headers.authorization });
      const account = {
        id: `acct_${opened.length}`,
        reference,
        status: 'pending',
        onboardingUrl: `https://provider.test/onboarding/acct_${opened.length}?x=1&y=2`,
      };
      if (key) byKey.set(key, account);
      response.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify(account));
    });
  });
  await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve));
  const { port } = provider.address() as AddressInfo;

  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'openstay-payments-')), 'openstay.sqlite');
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  app = await createApplication({
    paymentProviderUrl: `http://127.0.0.1:${port}`,
    paymentProviderKey: 'key_test',
    paymentWebhookSecret: SECRET,
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
  provider.close();
});

async function call(method: string, path: string, body?: unknown, token?: string, base = api) {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function outcome(operationId: string, token?: string, base = api) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const response = await fetch(`${base}/operations/${operationId}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    const body = await response.json();
    if (body.status !== 'PENDING') return body;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('the operation never ended');
}

async function command(method: string, path: string, body?: unknown, token?: string, base = api) {
  const response = await call(method, path, body, token, base);
  expect(response.status).toBe(202);
  return outcome((await response.json()).operationId, token, base);
}

async function accountWith(email: string, roles: string[], base = api): Promise<string> {
  expect(
    (await command('POST', '/accounts', { email, password: 'correct horse', roles }, undefined, base)).status,
  ).toBe('SUCCESS');
  const { token } = await (
    await call('POST', '/accounts/login', { email, password: 'correct horse' }, undefined, base)
  ).json();
  return token;
}

function webhook(event: object, { secret = SECRET, age = 0, sign = true } = {}) {
  const body = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000) - age;
  const signature = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return fetch(`${api}/payments/webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(sign ? { 'provider-signature': `t=${t},v1=${signature}` } : {}),
    },
    body,
  });
}

async function statusOf(token: string) {
  const read = await call('GET', '/hosts/me/payout-account', undefined, token);
  return ((await read.json()) as { status: string }).status;
}

const update = (id: string, status: string, created = Math.floor(Date.now() / 1000)) => ({
  id: `evt_${Math.random()}`,
  type: 'account.updated',
  created,
  data: { id, status },
});

describe('payout accounts', () => {
  it("opens a host's account with the provider once, and gives the same one again", async () => {
    const host = await accountWith('host@example.com', ['host']);

    const first = await command('POST', '/hosts/me/payout-account', undefined, host);
    const again = await command('POST', '/hosts/me/payout-account', undefined, host);

    expect(first.status).toBe('SUCCESS');
    expect(first.result).toEqual({
      id: 'acct_1',
      status: 'pending',
      onboardingUrl: 'https://provider.test/onboarding/acct_1?x=1&y=2',
    });
    expect(again.result).toEqual(first.result);
    expect(opened).toHaveLength(1);
    expect(opened[0].authorization).toBe('Bearer key_test');

    const read = await call('GET', '/hosts/me/payout-account', undefined, host);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual(first.result);
  });

  it('answers 404 while the host has none, and 401 to nobody', async () => {
    const host = await accountWith('fresh@example.com', ['host']);

    expect((await call('GET', '/hosts/me/payout-account', undefined, host)).status).toBe(404);
    expect((await call('GET', '/hosts/me/payout-account')).status).toBe(401);
  });

  it('refuses an account that is not a host', async () => {
    const traveller = await accountWith('traveller@example.com', ['traveller']);

    expect((await command('POST', '/hosts/me/payout-account', undefined, traveller)).status).toBe('ERROR');
    expect((await call('GET', '/hosts/me/payout-account', undefined, traveller)).status).toBe(404);
  });

  it("is enabled and disabled by the provider's webhook alone", async () => {
    const host = await accountWith('enabled@example.com', ['host']);
    const account = (await command('POST', '/hosts/me/payout-account', undefined, host)).result as { id: string };

    const enabled = await webhook(update(account.id, 'enabled', 1_000));
    expect(enabled.status).toBe(202);
    await outcome((await enabled.json()).operationId);
    expect(await statusOf(host)).toBe('enabled');

    const disabled = await webhook(update(account.id, 'disabled', 2_000));
    await outcome((await disabled.json()).operationId);
    expect(await statusOf(host)).toBe('disabled');

    const late = await webhook(update(account.id, 'enabled', 1_500));
    await outcome((await late.json()).operationId);
    expect(await statusOf(host)).toBe('disabled');
  });

  it('refuses a webhook with a wrong, a missing or an old signature, and changes nothing', async () => {
    const host = await accountWith('signed@example.com', ['host']);
    const account = (await command('POST', '/hosts/me/payout-account', undefined, host)).result as { id: string };

    expect((await webhook(update(account.id, 'enabled'), { secret: 'other' })).status).toBe(400);
    expect((await webhook(update(account.id, 'enabled'), { sign: false })).status).toBe(400);
    expect((await webhook(update(account.id, 'enabled'), { age: 301 })).status).toBe(400);

    expect(await statusOf(host)).toBe('pending');
  });

  it('answers 2xx to a valid webhook it does not act on', async () => {
    const unknownAccount = await webhook(update('acct_nobody', 'enabled'));
    const otherType = await webhook({ id: 'evt_x', type: 'payment.succeeded', created: 1, data: { id: 'pay_1' } });

    expect(unknownAccount.status).toBe(202);
    expect((await outcome((await unknownAccount.json()).operationId)).status).toBe('SUCCESS');
    expect(otherType.status).toBe(202);
    expect((await outcome((await otherType.json()).operationId)).status).toBe('SUCCESS');
  });
});
