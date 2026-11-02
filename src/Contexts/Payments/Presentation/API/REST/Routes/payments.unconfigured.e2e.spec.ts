import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/** A server started without PAYMENT_PROVIDER_URL starts, and what needs the provider is refused. */
let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'openstay-noprovider-')), 'openstay.sqlite');
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  app = await createApplication({ paymentProviderUrl: undefined });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

async function call(method: string, path: string, body?: unknown, token?: string) {
  return fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function outcome(operationId: string, token?: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const body = await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json();
    if (body.status !== 'PENDING') return body;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('the operation never ended');
}

describe('payout accounts without a provider', () => {
  it('refuses to open one, and has none to read', async () => {
    await outcome(
      (
        await (
          await call('POST', '/accounts', { email: 'h@example.com', password: 'correct horse', roles: ['host'] })
        ).json()
      ).operationId,
    );
    const { token } = await (
      await call('POST', '/accounts/login', { email: 'h@example.com', password: 'correct horse' })
    ).json();

    const opening = await call('POST', '/hosts/me/payout-account', undefined, token);
    expect(opening.status).toBe(202);
    expect((await outcome((await opening.json()).operationId, token)).status).toBe('ERROR');
    expect((await call('GET', '/hosts/me/payout-account', undefined, token)).status).toBe(404);
  });

  it('refuses every webhook, having no secret to check it against', async () => {
    const response = await call('POST', '/payments/webhook', {
      id: 'e',
      type: 'account.updated',
      created: 1,
      data: {},
    });

    expect(response.status).toBe(400);
  });
});
