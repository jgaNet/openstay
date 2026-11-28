import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A host reads what they earned by month, for a year (ADR 50). The route is answered from the ledger; this suite holds its refusals
 * and its shape: a host with no line reads an empty list, a caller who is not a host is 403, and a caller with no token is 401. The
 * months themselves are held by the adapter's suite, over the ledger.
 */
let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  app = await createApplication({});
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

type Settled = { status: string; result?: Record<string, unknown> };

async function settled(operationId: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (await fetch(`${api}/operations/${operationId}`)).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

describe('GET /hosts/me/earnings (ADR 50)', () => {
  it('answers 401 to a caller with no token', async () => {
    expect((await request('GET', '/hosts/me/earnings?year=2026')).status).toBe(401);
  });

  it('answers 403 to a signed-in account that is not a host', async () => {
    const traveller = await account('traveller-earnings-e2e@example.com', ['traveller']);

    expect((await request('GET', '/hosts/me/earnings?year=2026', undefined, traveller)).status).toBe(403);
  });

  it('answers 400 when the year is missing', async () => {
    const host = await account('host-earnings-missing-year-e2e@example.com', ['host']);

    expect((await request('GET', '/hosts/me/earnings', undefined, host)).status).toBe(400);
  });

  it('answers 400 when the year is not four digits, with the reason the domain gave', async () => {
    const host = await account('host-earnings-bad-year-e2e@example.com', ['host']);

    const response = await request('GET', '/hosts/me/earnings?year=26', undefined, host);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ message: 'A year is written YYYY, four digits, as in 2026' });
  });

  it('answers 200 with an empty list to a host who has no line in the year', async () => {
    const host = await account('host-earnings-empty-e2e@example.com', ['host']);

    const response = await request('GET', '/hosts/me/earnings?year=2026', undefined, host);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });
});
