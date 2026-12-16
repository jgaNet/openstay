import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * A city's cap on the nights a listing is let in a year (feature 93), over HTTP, across Regulations and Booking. An administrator
 * sets the cap, and the listing's host reads the nights its confirmed bookings take in a year against it. A confirmed stay that
 * would pass the cap is refused and takes none of its nights; a stay within it is confirmed. A request is not refused by the cap,
 * but its acceptance is, and a lifted cap refuses nothing.
 */
const ADMIN = 'admin-night-cap@example.com';

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    adminEmails: `Other@example.com, ${ADMIN}`,
  });
  administrators = administratorSignUp(suiteDatabaseUrl, `Other@example.com, ${ADMIN}`);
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
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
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

const listingBody = (city: string) => ({
  title: 'A place',
  city,
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 2000,
  cancellationPolicy: 'moderate',
});

async function listing(token: string, city: string, mode: 'instant' | 'request' = 'instant'): Promise<string> {
  const id = (await command('POST', '/listings', listingBody(city), token)).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  if (mode === 'request') await command('PUT', `/listings/${id}/booking-mode`, { mode }, token);
  return id;
}

const bookStay = async (token: string, listingId: string, checkIn: string, checkOut: string) => {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
  return command('POST', '/bookings', { quoteId }, token);
};

/** The administrator sets or lifts a city's cap: the route answers at once. */
const setCap = async (city: string, nights: number | null, token: string) => {
  const response = await request('PUT', `/admin/cities/${encodeURIComponent(city)}/night-cap`, { nights }, token);
  expect(response.status).toBe(200);
};

const nightsBooked = async (listingId: string, year: string, token: string) => {
  const response = await request('GET', `/listings/${listingId}/nights-booked?year=${year}`, undefined, token);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};

describe('Regulations → Booking', () => {
  let admin: string;
  beforeAll(async () => {
    admin = await account(ADMIN, ['host']);
  });

  it('refuses the stay that would pass the cap of its city in a year, and confirms the one that stays within it', async () => {
    const host = await account('host-night-cap-1@example.com', ['host']);
    const traveller = await account('traveller-night-cap-1@example.com', ['traveller']);
    const id = await listing(host, 'Bruges');

    // The administrator names the city as the route does: whatever its case, it is the same city.
    await setCap('BRUGES', 10, admin);

    expect(await bookStay(traveller, id, '2027-05-01', '2027-05-09')).toMatchObject({ status: 'SUCCESS' });
    expect(await bookStay(traveller, id, '2027-06-01', '2027-06-04')).toMatchObject({
      status: 'ERROR',
      error: 'NightCapReached',
    });
    expect(await bookStay(traveller, id, '2027-06-01', '2027-06-03')).toMatchObject({ status: 'SUCCESS' });

    expect(await nightsBooked(id, '2027', host)).toMatchObject({
      status: 200,
      body: { year: 2027, nights: 10, cap: 10 },
    });
  });

  it('refuses the acceptance of a request that would pass the cap, and keeps the request waiting', async () => {
    const host = await account('host-night-cap-2@example.com', ['host']);
    const traveller = await account('traveller-night-cap-2@example.com', ['traveller']);
    const id = await listing(host, 'Ghent', 'request');
    await setCap('Ghent', 4, admin);

    // Two requests, each within the cap alone: 3 nights, then 2. Accepting the first confirms 3; the second would make 5.
    const first = await bookStay(traveller, id, '2027-03-01', '2027-03-04');
    const second = await bookStay(traveller, id, '2027-04-01', '2027-04-03');
    expect(first.status).toBe('SUCCESS');
    expect(second.status).toBe('SUCCESS');

    expect(await command('POST', `/bookings/${first.result!.id}/accept`, undefined, host)).toMatchObject({
      status: 'SUCCESS',
    });
    expect(await command('POST', `/bookings/${second.result!.id}/accept`, undefined, host)).toMatchObject({
      status: 'ERROR',
      error: 'NightCapReached',
    });
    expect(await nightsBooked(id, '2027', host)).toMatchObject({ body: { nights: 3, cap: 4 } });
  });

  it('refuses nothing once the cap is lifted, and a stay is refused while the cap is set', async () => {
    const host = await account('host-night-cap-3@example.com', ['host']);
    const traveller = await account('traveller-night-cap-3@example.com', ['traveller']);
    const id = await listing(host, 'Leuven');

    await setCap('Leuven', 2, admin);
    expect(await bookStay(traveller, id, '2027-07-01', '2027-07-04')).toMatchObject({ status: 'ERROR' });

    await setCap('Leuven', null, admin);
    expect(await bookStay(traveller, id, '2027-07-01', '2027-07-04')).toMatchObject({ status: 'SUCCESS' });
    expect(await nightsBooked(id, '2027', host)).toMatchObject({ body: { nights: 3, cap: null } });
  });

  it('answers a city with no cap as null', async () => {
    const host = await account('host-night-cap-4@example.com', ['host']);
    const id = await listing(host, 'Mons');

    expect(await nightsBooked(id, '2030', host)).toMatchObject({ body: { year: 2030, nights: 0, cap: null } });
  });

  it('answers the nights of a listing only to its host, and refuses a year that is not four digits', async () => {
    const host = await account('host-night-cap-5@example.com', ['host']);
    const stranger = await account('stranger-night-cap-5@example.com', ['traveller']);
    const id = await listing(host, 'Namur');

    expect((await nightsBooked(id, '2031', stranger)).status).toBe(404);
    expect((await nightsBooked(id, 'twenty', host)).status).toBe(400);
  });
});
