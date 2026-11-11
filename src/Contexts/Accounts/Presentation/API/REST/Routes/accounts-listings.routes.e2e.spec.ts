import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Accounts → Listings (request 50, ADR 52): a host closes the account, and the listings it holds are archived in Listings, so a
 * listing the host was answered for is no longer found. The listing is found first by the id its create operation answered, and
 * the account is the one its sign-in names; the closing reaches Listings through the outbox, after its commit, so it is awaited.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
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

/** Follows an operation to its outcome, as the one who sent it may. */
async function settled(
  operationId: string,
  token?: string,
): Promise<{ status: string; result?: { id: string }; error?: unknown }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as { status: string; result?: { id: string }; error?: unknown };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

/** Sends a command and follows it to its outcome, as a client does. */
async function command(method: string, path: string, body: unknown, token?: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

/** Signs up, signs in, and reads back the account's own id, which is the id the host's requests are made for. */
async function signedUp(email: string, roles: string[]): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  expect((await settled(((await accepted.json()) as { operationId: string }).operationId)).status).toBe('SUCCESS');

  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const { token } = (await login.json()) as { token: string };
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

/** Polls until the check holds, for a fact that reaches the other context after the commit. */
async function eventually(check: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('The fact never reached Listings');
}

const flat = {
  title: 'A flat by the harbour',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 3000,
  cancellationPolicy: 'moderate',
};

describe('Accounts → Listings', () => {
  it('closing an account archives its listing: the listing answered by id is found until the closing, and not after', async () => {
    const host = await signedUp('accounts-listings-host@example.com', ['host']);

    const created = await command('POST', '/listings', flat, host.token);
    expect(created.status).toBe('SUCCESS');
    const id = (created.result as { id: string }).id;
    expect((await command('POST', `/listings/${id}/publish`, undefined, host.token)).status).toBe('SUCCESS');
    expect(await (await request('GET', `/listings/${id}`)).json()).toMatchObject({ id, status: 'published' });

    expect((await command('POST', '/accounts/me/close', {}, host.token)).status).toBe('SUCCESS');

    await eventually(async () => (await request('GET', `/listings/${id}`)).status === 404);
  });
});
