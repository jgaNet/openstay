import { Logger } from '@Architecture/Application';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/**
 * What the servers log is read by whoever runs them and kept where they keep logs (hardening PR 17): across the requests that carry
 * a password, a token, an address or a bank account — signing up, signing in, failing to, asking a reset, changing the address,
 * giving bank details — every line the logger is handed, its message, its fields and its error, holds none of them.
 */
const lines: string[] = [];
const write =
  (level: string) =>
  (...parts: unknown[]) =>
    lines.push(
      `${level} ${parts
        .map(part => (part instanceof Error ? `${part.message} ${part.stack ?? ''}` : JSON.stringify(part)))
        .join(' ')}`,
    );
const capturing: Logger = { info: write('info'), warn: write('warn'), error: write('error'), debug: write('debug') };

const EMAIL = 'logs.host@example.com';
const NEW_EMAIL = 'logs.moved@example.com';
const PASSWORD = 'a-long-secret-password';
const IBAN = 'FR7630006000011234567890189';

let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  app = await createApplication({
    databaseUrl: await createEphemeralUrl(),
    logger: capturing,
    // Named before any account has them: the start logs that it skipped them, by their first letter and domain.
    demoEmails: EMAIL,
    testerEmails: NEW_EMAIL,
    mailFrom: 'Akoste <akoste@logs.test>',
    mailer: async () => undefined,
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

async function settled(operationId: string, token?: string) {
  for (const until = Date.now() + 15_000; Date.now() < until;) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as { status: string };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('The operation never ended');
}

const operation = async (response: Response, token?: string) => {
  const body = (await response.json()) as { operationId?: string };
  return body.operationId ? settled(body.operationId, token) : body;
};

it('logs no password, token, address or bank account, whatever the requests that carry them', async () => {
  await operation(await request('POST', '/accounts', { email: EMAIL, password: PASSWORD, roles: ['host'] }));
  // The same address again, refused: the refusal is logged by its name, not by the address.
  await operation(await request('POST', '/accounts', { email: EMAIL, password: PASSWORD, roles: ['host'] }));

  expect((await request('POST', '/accounts/login', { email: EMAIL, password: 'not-the-password' })).status).toBe(401);
  const { token } = (await (await request('POST', '/accounts/login', { email: EMAIL, password: PASSWORD })).json()) as {
    token: string;
  };
  expect(token).toBeTruthy();

  await operation(await request('POST', '/accounts/password/reset-request', { email: EMAIL }));
  await operation(
    await request('POST', '/accounts/password/reset', { token: 'a-made-up-reset-token', password: PASSWORD }),
  );
  await operation(
    await request('POST', '/accounts/me/email', { email: NEW_EMAIL, password: 'not-the-password' }, token),
    token,
  );
  await operation(
    await request('PUT', '/hosts/me/bank-details', { iban: IBAN, holder: 'Logs Host', password: 'nope' }, token),
    token,
  );
  await operation(
    await request('POST', '/hosts/me/bank-details/proposals', { iban: IBAN, holder: 'Logs Host' }, token),
    token,
  );
  // A token that proves nothing, and one sent in a query string.
  await request('GET', '/accounts/me', undefined, `${token}x`);
  await fetch(`${api}/accounts/me?token=${encodeURIComponent(token)}&email=${encodeURIComponent(EMAIL)}`);

  const logged = lines.join('\n');
  expect(lines.length).toBeGreaterThan(0);
  for (const secret of [PASSWORD, 'not-the-password', token, EMAIL, NEW_EMAIL, IBAN, 'a-made-up-reset-token']) {
    expect({ secret, found: logged.includes(secret) }).toEqual({ secret, found: false });
  }
});
