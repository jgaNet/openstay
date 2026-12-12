import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Where a booking came from (the direct-channel storm), over HTTP: POST /v1/bookings takes an optional `source`, a value outside the
 * list is the operation's error by name, never a 400 of the body; the traveller never reads it; and the host reads, at GET
 * /v1/hosts/me/booking-sources?year=YYYY, per month and per source, the bookings and the nights of their confirmed stays.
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

type Settled = { status: string; result?: { id: string } };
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
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

const listingBody = {
  title: 'A place',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
};

/** A published listing, in request mode when asked, and its id. */
async function publishedListing(token: string, mode?: 'instant' | 'request'): Promise<string> {
  const id = (await command('POST', '/listings', listingBody, token)).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  if (mode) await command('PUT', `/listings/${id}/booking-mode`, { mode }, token);
  return id;
}

async function booked(
  token: string,
  listingId: string,
  checkIn: string,
  checkOut: string,
  source?: unknown,
): Promise<Settled & { error?: unknown }> {
  const quoted = await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token);
  return command(
    'POST',
    '/bookings',
    { quoteId: quoted.result!.id, ...(source === undefined ? {} : { source }) },
    token,
  );
}

type Figure = { month: string; source: string; bookings: number; nights: number };

async function sources(token: string | undefined, year = '2027') {
  const response = await request('GET', `/hosts/me/booking-sources?year=${year}`, undefined, token);
  return { status: response.status, body: (await response.json()) as Figure[] };
}

describe('POST /v1/bookings with a source, and GET /v1/hosts/me/booking-sources', () => {
  it('keeps the source of each booking, a link’s when none is said, and counts the confirmed stays per month and source', async () => {
    const host = await account('sources-host-1@example.com', ['host']);
    const otherHost = await account('sources-host-2@example.com', ['host']);
    const traveller = await account('sources-traveller-1@example.com', ['traveller']);
    const instant = await publishedListing(host);
    const requests = await publishedListing(host, 'request');
    const elsewhere = await publishedListing(otherHost);

    expect((await booked(traveller, instant, '2027-03-02', '2027-03-05', 'hostPage')).status).toBe('SUCCESS');
    expect((await booked(traveller, instant, '2027-03-10', '2027-03-12', 'widget')).status).toBe('SUCCESS');
    expect((await booked(traveller, instant, '2027-04-01', '2027-04-02', 'search')).status).toBe('SUCCESS');
    expect((await booked(traveller, instant, '2027-04-10', '2027-04-14')).status).toBe('SUCCESS');
    // A request waits for its host: not a confirmed stay, until accepted.
    const waiting = await booked(traveller, requests, '2027-03-20', '2027-03-22', 'widget');
    expect(waiting.status).toBe('SUCCESS');
    await booked(traveller, elsewhere, '2027-03-02', '2027-03-04', 'hostPage');

    expect(await sources(host)).toEqual({
      status: 200,
      body: [
        { month: '2027-03', source: 'hostPage', bookings: 1, nights: 3 },
        { month: '2027-03', source: 'widget', bookings: 1, nights: 2 },
        { month: '2027-04', source: 'search', bookings: 1, nights: 1 },
        { month: '2027-04', source: 'link', bookings: 1, nights: 4 },
      ],
    });

    expect((await command('POST', `/bookings/${waiting.result!.id}/accept`, undefined, host)).status).toBe('SUCCESS');
    expect((await sources(host)).body).toContainEqual({ month: '2027-03', source: 'widget', bookings: 2, nights: 4 });
    expect((await sources(otherHost)).body).toEqual([{ month: '2027-03', source: 'hostPage', bookings: 1, nights: 2 }]);
    expect((await sources(host, '2026')).body).toEqual([]);
  });

  it('refuses a source outside the list as the operation’s error, by name, and answers a source that is not text with 400', async () => {
    const host = await account('sources-host-3@example.com', ['host']);
    const traveller = await account('sources-traveller-3@example.com', ['traveller']);
    const listing = await publishedListing(host);

    expect(await booked(traveller, listing, '2027-05-02', '2027-05-04', 'facebook')).toMatchObject({
      status: 'ERROR',
      error: 'UnknownBookingSource',
    });
    const quoted = await command(
      'POST',
      '/quotes',
      { listingId: listing, checkIn: '2027-05-02', checkOut: '2027-05-04', guests: 2 },
      traveller,
    );
    expect((await request('POST', '/bookings', { quoteId: quoted.result!.id, source: 3 }, traveller)).status).toBe(400);
    expect((await sources(host)).body).toEqual([]);
  });

  it('never shows the source to the traveller', async () => {
    const host = await account('sources-host-4@example.com', ['host']);
    const traveller = await account('sources-traveller-4@example.com', ['traveller']);
    const listing = await publishedListing(host);
    const id = (await booked(traveller, listing, '2027-06-02', '2027-06-04', 'widget')).result!.id;

    const read = await request('GET', `/bookings/${id}`, undefined, traveller);
    expect(read.status).toBe(200);
    expect(JSON.stringify(await read.json())).not.toContain('widget');
  });

  it('refuses a year that is not one with 400, an account that is not a host with 403, and nobody with 401', async () => {
    const host = await account('sources-host-5@example.com', ['host']);
    const traveller = await account('sources-traveller-5@example.com', ['traveller']);

    expect((await sources(host, '27')).status).toBe(400);
    expect((await sources(traveller)).status).toBe(403);
    expect((await sources(undefined)).status).toBe(401);
  });
});

describe('Listings → Booking', () => {
  it('counts a booking from the host’s page against the listing Listings made, under the id it answered', async () => {
    const host = await account('sources-host-6@example.com', ['host']);
    const traveller = await account('sources-traveller-6@example.com', ['traveller']);
    const listingId = (await command('POST', '/listings', listingBody, host)).result!.id;
    await command('POST', `/listings/${listingId}/publish`, undefined, host);

    const bookingId = (await booked(traveller, listingId, '2027-07-02', '2027-07-05', 'hostPage')).result!.id;

    const read = (await (await request('GET', `/bookings/${bookingId}`, undefined, host)).json()) as {
      listingId: string;
    };
    expect(read.listingId).toBe(listingId);
    expect((await sources(host)).body).toEqual([{ month: '2027-07', source: 'hostPage', bookings: 1, nights: 3 }]);
  });
});

describe('Accounts → Booking', () => {
  it('counts the stays of the host Accounts made, under the id Accounts answers for that account', async () => {
    const host = await account('sources-host-7@example.com', ['host']);
    const hostId = ((await (await request('GET', '/accounts/me', undefined, host)).json()) as { id: string }).id;
    const traveller = await account('sources-traveller-7@example.com', ['traveller']);
    const listingId = await publishedListing(host);

    const bookingId = (await booked(traveller, listingId, '2027-08-02', '2027-08-04', 'widget')).result!.id;

    // Booking asks Accounts whether that id is a host's: the figures answer, and the stay is the host's by that same id.
    const read = (await (await request('GET', `/bookings/${bookingId}`, undefined, host)).json()) as { hostId: string };
    expect(read.hostId).toBe(hostId);
    expect(await sources(host)).toEqual({
      status: 200,
      body: [{ month: '2027-08', source: 'widget', bookings: 1, nights: 2 }],
    });
  });
});
