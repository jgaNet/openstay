import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * An administrator reconciles a day: the provider's transactions of that day against Akoste's ledger (ADR 41). The application runs
 * against a fake of the provider, which lists the transactions of one day; the ledger of this suite holds no movement, so every movement
 * the provider lists is a mismatch, and the answer names each one. Only an administrator, named by ADMIN_EMAILS, is answered.
 */
const PROVIDER_KEY = 'sk_test_reconciliation';
const DAY = '2026-03-02';
const ADMIN = 'root@example.com';

const TRANSACTIONS = [
  { id: 'ch_1', type: 'charge', amount: 12000, reference: 'bk_1', object: 'pay_1', at: '2026-03-02T10:00:00.000Z' },
  { id: 'po_1', type: 'payout', amount: -9000, reference: 'bk_2', object: 'po_1', at: '2026-03-02T12:00:00.000Z' },
];

let provider: Server;
let providerUrl: string;
let asked: string[];

beforeAll(async () => {
  asked = [];
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    const send = (status: number, body: unknown) =>
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) return send(401, { error: 'key' });

    const url = new URL(request.url ?? '/', 'http://provider.test');
    if (url.pathname !== '/transactions') return send(404, { error: 'not found' });

    const date = url.searchParams.get('date') ?? '';
    asked.push(date);
    return send(200, date === DAY ? TRANSACTIONS : []);
  });
  await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve));
  providerUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>(resolve => provider.close(() => resolve()));
});

let app: FastifyApplication;
let api: string;
let adminToken: string;
beforeAll(async () => {
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    paymentProviderUrl: providerUrl,
    paymentProviderKey: PROVIDER_KEY,
    adminEmails: `Other@example.com, ${ADMIN}`,
  });
  administrators = administratorSignUp(suiteDatabaseUrl, `Other@example.com, ${ADMIN}`);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
  adminToken = await signedIn(ADMIN, ['host']);
});
afterAll(() => app.stop());

const request = (path: string, token?: string) =>
  fetch(`${api}${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });

type Settled = { status: string };

async function settled(operationId: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (await fetch(`${api}/operations/${operationId}`)).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function signedIn(email: string, roles: string[]): Promise<string> {
  const accepted = await fetch(`${api}/accounts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: administrators.address(email), password: 'a-long-password', roles }),
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await fetch(`${api}/accounts/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'a-long-password' }),
  });
  return ((await login.json()) as { token: string }).token;
}

describe('GET /v1/admin/reconciliation', () => {
  it('answers 401 to a caller who is not signed in', async () => {
    expect((await request(`/admin/reconciliation?date=${DAY}`)).status).toBe(401);
  });

  it('answers 403 to a signed-in account that is not an administrator, and asks the provider nothing', async () => {
    const traveller = await signedIn('traveller@example.com', ['traveller']);
    const response = await request(`/admin/reconciliation?date=${DAY}`, traveller);

    expect(response.status).toBe(403);
    expect(asked).toEqual([]);
  });

  it('answers 400 to a day that is not a day of the calendar, before it asks the provider', async () => {
    const response = await request('/admin/reconciliation?date=2026-02-30', adminToken);

    expect(response.status).toBe(400);
    expect(asked).toEqual([]);
  });

  it('compares the day with the ledger for an administrator, and names each movement the two sides do not share', async () => {
    const response = await request(`/admin/reconciliation?date=${DAY}`, adminToken);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      date: DAY,
      matched: 0,
      mismatches: [
        { type: 'charge', reference: 'bk_1', currency: 'EUR', provider: 12000, akoste: null },
        { type: 'payout', reference: 'bk_2', currency: 'EUR', provider: -9000, akoste: null },
      ],
    });
    expect(asked).toEqual([DAY]);
  });

  it('answers an administrator a day with no movement at all as matching nothing', async () => {
    const response = await request('/admin/reconciliation?date=2026-03-03', adminToken);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ date: '2026-03-03', matched: 0, mismatches: [] });
  });
});
