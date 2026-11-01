import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

// A request expires 3 seconds after it is made here, and the sweep runs every second (storm request-to-book).
const TTL_SECONDS = 3;
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  process.env.BOOKING_REQUEST_TTL_SECONDS = String(TTL_SECONDS);
  process.env.BOOKING_REQUEST_SWEEP_SECONDS = '1';
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const send = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
const read = (path: string, token?: string) => send('GET', path, undefined, token);
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

type Outcome = { status: string; result?: { id: string }; error?: { type: string } };

async function outcome(response: Response, token?: string): Promise<Outcome> {
  expect(response.status).toBe(202);
  const { operationId } = await response.json();
  for (let attempt = 0; attempt < 50; attempt++) {
    const record = await (await read(`/operations/${operationId}`, token)).json();
    if (record.status !== 'PENDING') return record;
    await pause(20);
  }
  throw new Error(`Operation ${operationId} never ended`);
}

async function account(email: string, roles: string[]): Promise<string> {
  await outcome(await send('POST', '/accounts', { email, password: 'correct horse', roles }));
  const login = await send('POST', '/accounts/login', { email, password: 'correct horse' });
  return (await login.json()).token;
}

const inDays = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

describe('a request to book', () => {
  let host: string;
  let traveller: string;
  let other: string;
  let listing: string;
  const command = async (method: string, path: string, body: unknown, token: string) =>
    outcome(await send(method, path, body, token), token);
  const quote = async (from: number, to: number, token = traveller) =>
    command('POST', '/quotes', { listingId: listing, checkIn: inDays(from), checkOut: inDays(to), guests: 2 }, token);
  const request = async (from: number, to: number, token = traveller) =>
    (await command('POST', '/bookings', { quoteId: (await quote(from, to, token)).result!.id }, token)).result!.id;
  const booking = async (id: string, token = traveller) => (await read(`/bookings/${id}`, token)).json();
  const found = async (from: number, to: number) =>
    (
      (await (
        await read(`/listings?city=Requestham&checkIn=${inDays(from)}&checkOut=${inDays(to)}&guests=1`)
      ).json()) as { id: string }[]
    ).map(({ id }) => id);

  beforeAll(async () => {
    host = await account('request-host@example.com', ['host', 'traveller']);
    traveller = await account('request-traveller@example.com', ['traveller']);
    other = await account('request-other@example.com', ['traveller']);
    const drafted = await command(
      'POST',
      '/listings',
      {
        title: 'A place on request',
        city: 'Requestham',
        capacity: 3,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      host,
    );
    listing = drafted.result!.id;
    await command('POST', `/listings/${listing}/publish`, undefined, host);
  });

  it('is made at a listing its host set to request; the mode is the listing’s to know', async () => {
    expect(await (await read(`/listings/${listing}`, host)).json()).toMatchObject({ bookingMode: 'instant' });
    const unknown = await command('PUT', `/listings/${listing}/booking-mode`, { mode: 'sometimes' }, host);
    expect(unknown.error?.type).toBe('UnknownBookingMode');
    expect((await send('PUT', `/listings/${listing}/booking-mode`, {}, host)).status).toBe(400);
    const notHost = await command('PUT', `/listings/${listing}/booking-mode`, { mode: 'request' }, traveller);
    expect(notHost.error?.type).toBe('NotTheListingHost');
    expect((await command('PUT', `/listings/${listing}/booking-mode`, { mode: 'request' }, host)).status).toBe(
      'SUCCESS',
    );
    expect(await (await read(`/listings/${listing}`, host)).json()).toMatchObject({ bookingMode: 'request' });
  });

  it('holds its nights while it waits: nobody books or quotes them, the host cannot block them, search skips it', async () => {
    const id = await request(10, 12);
    const waiting = await booking(id);
    expect(waiting.status).toBe('requested');
    expect(Date.parse(waiting.expiresAt)).toBeGreaterThan(Date.now());

    expect((await quote(11, 13, other)).error?.type).toBe('NightsNotAvailable');
    const blocked = await command('POST', `/listings/${listing}/block`, { from: inDays(10), to: inDays(11) }, host);
    expect(blocked.status).toBe('ERROR');
    expect(await found(10, 12)).toEqual([]);
  });

  it('is accepted by its host only, and is then confirmed', async () => {
    const id = await request(20, 22);
    expect((await command('POST', `/bookings/${id}/accept`, undefined, traveller)).error?.type).toBe(
      'NotTheBookingHost',
    );
    expect((await command('POST', `/bookings/${id}/accept`, undefined, other)).error?.type).toBe('NotFound');
    expect((await command('POST', `/bookings/${id}/accept`, undefined, host)).status).toBe('SUCCESS');
    const confirmed = await booking(id);
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.expiresAt).toBeUndefined();
    expect((await command('POST', `/bookings/${id}/decline`, undefined, host)).error?.type).toBe('RequestNotWaiting');
    expect(await found(20, 22)).toEqual([]);
  });

  it('is declined by its host, and its nights are free again', async () => {
    const id = await request(30, 32);
    expect((await command('POST', `/bookings/${id}/decline`, undefined, host)).status).toBe('SUCCESS');
    expect((await booking(id)).status).toBe('declined');
    expect(await found(30, 32)).toEqual([listing]);
    expect((await quote(30, 32, other)).status).toBe('SUCCESS');
  });

  it('stays a request when the mode changes after it is made', async () => {
    const id = await request(40, 42);
    await command('PUT', `/listings/${listing}/booking-mode`, { mode: 'instant' }, host);
    expect((await booking(id)).status).toBe('requested');
    const instant = await request(50, 52);
    expect((await booking(instant)).status).toBe('confirmed');
    await command('PUT', `/listings/${listing}/booking-mode`, { mode: 'request' }, host);
    expect((await command('POST', `/bookings/${id}/accept`, undefined, host)).status).toBe('SUCCESS');
  });

  it('expires when its host does not decide in time: it reads as expired, its nights are free, deciding is refused', async () => {
    const id = await request(60, 62);
    await pause(TTL_SECONDS * 1000 + 100);
    const expired = await booking(id);
    expect(expired.status).toBe('expired');
    expect(expired.expiresAt).toBeUndefined();
    expect(await found(60, 62)).toEqual([listing]);
    expect((await command('POST', `/bookings/${id}/accept`, undefined, host)).error?.type).toBe('RequestExpired');
    expect((await command('POST', `/bookings/${id}/decline`, undefined, host)).status).toBe('ERROR');
    // The sweep writes it down; it still reads as expired, and the nights stay free.
    await pause(1500);
    expect((await booking(id)).status).toBe('expired');
    expect((await quote(60, 62, other)).status).toBe('SUCCESS');
  }, 15000);
});
