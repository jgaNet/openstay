import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * Accounts → Booking, over HTTP (request 66): an administrator suspends a host, and Booking hears of it through Accounts' word,
 * found by the id Accounts answered. The host's listing leaves search and cannot be quoted; the host's stay to come is cancelled by
 * the platform, refunded in full, and in its traveller's history with nobody named; a stay already begun is left alone. Reinstated,
 * the listing is found and booked again, and nothing cancelled comes back.
 */
const ADMIN = 'suspension-admin@example.com';

let app: FastifyApplication;
let api: string;
let adminToken: string;
beforeAll(async () => {
  app = await createApplication({ databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()), adminEmails: ADMIN });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
  adminToken = await account(ADMIN, ['host']);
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

type Settled = { status: string; result?: { id: string }; error?: string };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

/** Sends a command, follows it to its outcome, and answers the outcome. */
async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

/** Polls a read until `done` holds of it, as the suspension reaches Booking through the outbox, after the command answers. */
async function eventually<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (let attempt = 0; attempt < 400 && !done(value); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
    value = await read();
  }
  return value;
}

const listingBody = {
  title: 'A place',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 2000,
  cancellationPolicy: 'flexible',
};

async function publishedListing(token: string): Promise<string> {
  const id = (await command('POST', '/listings', listingBody, token)).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

const quote = (token: string, listingId: string, checkIn: string, checkOut: string) =>
  command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token);

const searchedIds = async (): Promise<string[]> =>
  ((await (await request('GET', '/listings?city=Lisbon')).json()) as { id: string }[]).map(each => each.id);

describe('Accounts → Booking: a suspended host (request 66)', () => {
  let hostId: string;
  let host: string;
  let traveller: string;
  let listingId: string;
  let bookingId: string;
  let total: number;

  beforeAll(async () => {
    host = await account('suspended-host@example.com', ['host']);
    hostId = ((await (await request('GET', '/accounts/me', undefined, host)).json()) as { id: string }).id;
    traveller = await account('suspended-traveller@example.com', ['traveller']);
    listingId = await publishedListing(host);

    // Check-in in 2027: after today on any day these tests run on, so the stay is one to come.
    const priced = await quote(traveller, listingId, '2027-05-02', '2027-05-05');
    const booked = await command('POST', '/bookings', { quoteId: priced.result!.id }, traveller);
    bookingId = booked.result!.id;
    total = ((await (await request('GET', `/bookings/${bookingId}`, undefined, traveller)).json()) as { total: number })
      .total;
  });

  it('suspends the host: its stay to come is cancelled by the platform and refunded in full, and its listing leaves search', async () => {
    const suspended = await command(
      'POST',
      `/admin/accounts/${hostId}/suspend`,
      { reason: 'Cheating travellers' },
      adminToken,
    );
    expect(suspended.status).toBe('SUCCESS');

    const booking = await eventually(
      async () =>
        (await (await request('GET', `/bookings/${bookingId}`, undefined, traveller)).json()) as Record<
          string,
          unknown
        >,
      view => view.status === 'cancelled',
    );
    expect(booking).toMatchObject({
      status: 'cancelled',
      cancellation: { by: 'platform', refundable: total },
    });

    const history = (await (await request('GET', `/bookings/${bookingId}/history`, undefined, traveller)).json()) as {
      status: string;
      by: string | null;
    }[];
    expect(history.at(-1)).toMatchObject({ status: 'cancelled', by: null });

    expect(await searchedIds()).not.toContain(listingId);
  });

  it("refuses a quote of the suspended host's listing, as a failed operation", async () => {
    const refused = await quote(traveller, listingId, '2027-06-02', '2027-06-04');
    expect(refused.status).toBe('ERROR');
    expect(refused.error).toBe('HostSuspended');
  });

  it('reinstates the host: its listing is found and quoted again, and nothing cancelled comes back', async () => {
    const reinstated = await command(
      'POST',
      `/admin/accounts/${hostId}/reinstate`,
      { note: 'Cleared after review' },
      adminToken,
    );
    expect(reinstated.status).toBe('SUCCESS');

    const found = await eventually(searchedIds, ids => ids.includes(listingId));
    expect(found).toContain(listingId);

    const again = await quote(traveller, listingId, '2027-06-02', '2027-06-04');
    expect(again.status).toBe('SUCCESS');

    const booking = (await (await request('GET', `/bookings/${bookingId}`, undefined, traveller)).json()) as {
      status: string;
    };
    expect(booking.status).toBe('cancelled');
  });
});
