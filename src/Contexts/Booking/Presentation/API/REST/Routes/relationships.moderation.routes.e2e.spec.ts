import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * The link Booking has to Moderation (feature 68, ADR 71), over HTTP: a traveller's cancellations are made through Booking's API, and
 * Moderation raises the flag for the traveller, which an administrator reads at GET /admin/flags. The flag is about the traveller, the
 * account the booking answered as its traveller, so it is found by that account's id.
 */
const ADMIN = 'rel-booking-moderation-admin@example.com';
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()), adminEmails: ADMIN });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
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

type Settled = { status: string; error?: string; result?: { id: string } };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(email: string, roles: string[]): Promise<{ id: string; token: string }> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { id: me.id, token };
}

type Flag = { id: string; accountId: string; kind: string; at: string };

describe('Booking → Moderation', () => {
  it('raises the flag for a traveller who cancels their bookings, found by the traveller’s account id the bookings answered', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account('rel-booking-moderation-host@example.com', ['host']);
    const traveller = await account('rel-booking-moderation-traveller@example.com', ['traveller']);
    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A flat',
          city: 'Lisbon',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id;
    await command('POST', `/listings/${listingId}/publish`, undefined, host.token);

    for (let n = 0; n < 4; n++) {
      const checkIn = new Date(Date.UTC(2027, 8, 1 + n * 5)).toISOString().slice(0, 10);
      const checkOut = new Date(Date.UTC(2027, 8, 3 + n * 5)).toISOString().slice(0, 10);
      const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, traveller.token))
        .result!.id;
      const bookingId = (await command('POST', '/bookings', { quoteId }, traveller.token)).result!.id;
      expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller.token)).status).toBe(
        'SUCCESS',
      );
    }

    let mine: Flag[] = [];
    for (let attempt = 0; attempt < 400 && mine.length === 0; attempt++) {
      const flags = (await (await request('GET', '/admin/flags', undefined, admin.token)).json()) as Flag[];
      mine = flags.filter(each => each.accountId === traveller.id);
      if (mine.length === 0) await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(mine).toMatchObject([{ accountId: traveller.id, kind: 'many-cancellations' }]);
  }, 60_000);
});
