import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A host's dashboard over HTTP: the host reads the requested and confirmed bookings of all their listings that share a
 * night with a range, in check-in order, and the occupancy of each of their listings, whatever its state; a booking
 * declined is not shown; a range that makes no sense is refused; and an account that is not a host is refused.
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

async function stay(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoted = await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token);
  return (await command('POST', '/bookings', { quoteId: quoted.result!.id }, token)).result!.id;
}

const dashboard = async (path: string, token?: string) => {
  const response = await request('GET', path, undefined, token);
  return { status: response.status, body: (await response.json()) as unknown };
};

type Booked = { id: string; listingId: string; checkIn: string; status: string };
type Occupied = {
  listingId: string;
  availableNights: number;
  bookedNights: number;
  elsewhereNights: number;
  occupancy: number;
};

describe("A host's dashboard", () => {
  it('lists the requested and confirmed bookings of the host’s listings that share a night with the range, in check-in order', async () => {
    const host = await account('host-dashboard-1@example.com', ['host']);
    const otherHost = await account('host-dashboard-2@example.com', ['host']);
    const traveller = await account('traveller-dashboard-1@example.com', ['traveller']);
    const instant = await publishedListing(host);
    const requests = await publishedListing(host, 'request');
    const elsewhere = await publishedListing(otherHost);

    const confirmed = await stay(traveller, instant, '2027-03-02', '2027-03-05');
    await stay(traveller, elsewhere, '2027-03-03', '2027-03-04');
    const declined = await stay(traveller, requests, '2027-03-10', '2027-03-12');
    expect((await command('POST', `/bookings/${declined}/decline`, undefined, host)).status).toBe('SUCCESS');
    const waiting = await stay(traveller, requests, '2027-03-14', '2027-03-16');

    const march = (await dashboard('/hosts/me/bookings?from=2027-03-01&to=2027-03-31', host)).body as Booked[];
    expect(march.map(each => [each.id, each.status])).toEqual([
      [confirmed, 'confirmed'],
      [waiting, 'requested'],
    ]);
    expect(march.map(each => each.listingId)).toEqual([instant, requests]);

    // The night of check-out is not a night of the stay: a range that starts on it finds nothing of that stay.
    expect(((await dashboard('/hosts/me/bookings?from=2027-03-05&to=2027-03-06', host)).body as Booked[]).length).toBe(
      0,
    );
    // The night before check-in is not one of it either; the last night of it is.
    expect(((await dashboard('/hosts/me/bookings?from=2027-03-01&to=2027-03-02', host)).body as Booked[]).length).toBe(
      0,
    );
    expect(
      ((await dashboard('/hosts/me/bookings?from=2027-03-04&to=2027-03-05', host)).body as Booked[]).map(
        each => each.id,
      ),
    ).toEqual([confirmed]);
  });

  it('gives each listing the host has its occupancy over the range, in listing id order, whatever its state', async () => {
    const host = await account('host-dashboard-3@example.com', ['host']);
    const traveller = await account('traveller-dashboard-2@example.com', ['traveller']);
    const booked = await publishedListing(host);
    const requested = await publishedListing(host, 'request');
    const drafted = (await command('POST', '/listings', listingBody, host)).result!.id;

    await command('POST', `/listings/${booked}/block`, { from: '2027-03-20', to: '2027-03-22' }, host);
    await stay(traveller, booked, '2027-03-02', '2027-03-05');
    await stay(traveller, requested, '2027-03-14', '2027-03-16');

    const occupancy = (await dashboard('/hosts/me/occupancy?from=2027-03-01&to=2027-03-31', host)).body as Occupied[];
    const ids = occupancy.map(each => each.listingId);
    expect(ids.length).toBe(3);
    expect(ids).toEqual([...ids].sort());
    const of = (id: string) => occupancy.find(each => each.listingId === id);

    // 30 nights, 2 blocked: 28 could be booked; the 3 confirmed nights of the stay make 300 / 28, rounded down.
    expect(of(booked)).toEqual({
      listingId: booked,
      availableNights: 28,
      bookedNights: 3,
      elsewhereNights: 0,
      occupancy: 10,
    });
    // A request still waiting takes nights but is no confirmed booking.
    expect(of(requested)).toEqual({
      listingId: requested,
      availableNights: 30,
      bookedNights: 0,
      elsewhereNights: 0,
      occupancy: 0,
    });
    // A listing in draft has no night taken, and is listed all the same.
    expect(of(drafted)).toEqual({
      listingId: drafted,
      availableNights: 30,
      bookedNights: 0,
      elsewhereNights: 0,
      occupancy: 0,
    });

    // A range of nights all blocked could be booked by none: the occupancy is 0, not a division by zero.
    const blocked = (await dashboard('/hosts/me/occupancy?from=2027-03-20&to=2027-03-22', host)).body as Occupied[];
    expect(blocked.find(each => each.listingId === booked)).toEqual({
      listingId: booked,
      availableNights: 0,
      bookedNights: 0,
      elsewhereNights: 0,
      occupancy: 0,
    });
  });

  it('shows a host their own listings only, refuses an account that is not a host, and refuses a range that makes no sense', async () => {
    const host = await account('host-dashboard-4@example.com', ['host']);
    const traveller = await account('traveller-dashboard-3@example.com', ['traveller']);
    const listing = await publishedListing(host);
    await stay(traveller, listing, '2027-04-02', '2027-04-05');

    expect((await dashboard('/hosts/me/bookings?from=2027-04-01&to=2027-04-30', traveller)).status).toBe(403);
    expect((await dashboard('/hosts/me/occupancy?from=2027-04-01&to=2027-04-30', traveller)).status).toBe(403);
    expect((await dashboard('/hosts/me/bookings?from=2027-04-01&to=2027-04-30')).status).toBe(401);
    expect((await dashboard('/hosts/me/occupancy?from=2027-04-01&to=2027-04-30')).status).toBe(401);

    expect((await dashboard('/hosts/me/bookings?from=2027-04-05&to=2027-04-05', host)).status).toBe(400);
    expect((await dashboard('/hosts/me/occupancy?from=2027-04-05&to=2027-04-01', host)).status).toBe(400);

    const other = (await dashboard('/hosts/me/occupancy?from=2027-04-02&to=2027-04-05', host)).body as Occupied[];
    expect(other.map(each => each.listingId)).toEqual([listing]);
  });
});

/** An account made through the API, with the id its operation answered, and its token. */
async function accountWithId(email: string, roles: string[]): Promise<{ id: string; token: string }> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  // Signing up answers the account's id as the operation's result.
  const made = (await settled(((await accepted.json()) as { operationId: string }).operationId)) as unknown as {
    result: string;
  };
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return { id: made.result, token: ((await login.json()) as { token: string }).token };
}

describe('Accounts → Booking', () => {
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

  it('the host’s day (the host-today storm) is the day of the host Accounts made, by its id: who arrives today and which requests wait, on OpenStay’s day; only to a host', async () => {
    const { id: hostId, token: host } = await accountWithId('host-day-1@example.com', ['host']);
    const traveller = await account('traveller-day-1@example.com', ['traveller']);
    const instant = await publishedListing(host);
    const requests = await publishedListing(host, 'request');

    const arriving = await stay(traveller, instant, day(0), day(2));
    const later = await stay(traveller, instant, day(20), day(22));
    const waiting = await stay(traveller, requests, day(40), day(42));

    const read = await dashboard('/hosts/me/day', host);
    expect(read.status).toBe(200);
    const body = read.body as {
      day: string;
      arrivals: Booked[];
      departures: Booked[];
      staying: Booked[];
      requests: Booked[];
    };
    expect(body.day).toBe(day(0));
    expect(body.arrivals.map(each => [each.id, each.status])).toEqual([[arriving, 'confirmed']]);
    expect(body.departures).toEqual([]);
    expect(body.staying).toEqual([]);
    expect(body.requests.map(each => [each.id, each.status])).toEqual([[waiting, 'requested']]);
    expect([...body.arrivals, ...body.requests].map(each => (each as Booked & { hostId: string }).hostId)).toEqual([
      hostId,
      hostId,
    ]);
    expect([...body.arrivals, ...body.requests].map(each => each.id)).not.toContain(later);

    // The fourteen coming nights of each listing: the stay arriving tonight, confirmed and not paid yet, waits for its payment.
    const coming = (
      body as unknown as { coming: { nights: string[]; listings: { listingId: string; nights: string[] }[] } }
    ).coming;
    expect(coming.nights).toHaveLength(14);
    expect(coming.nights[0]).toBe(day(0));
    expect(coming.listings.map(each => each.listingId)).toEqual([instant, requests].sort());
    const atInstant = coming.listings.find(each => each.listingId === instant)!.nights;
    expect(atInstant.slice(0, 3)).toEqual(['waiting', 'waiting', 'free']);

    expect((await dashboard('/hosts/me/day', traveller)).status).toBe(403);
    expect((await dashboard('/hosts/me/day')).status).toBe(401);
  });
});

describe('Listings → Booking', () => {
  it('the host’s coming days (the host-today storm) show the listing Listings made, by the id its operation answered, with its title; an archived one is left out', async () => {
    const host = await account('host-day-listings@example.com', ['host']);
    const made = await command('POST', '/listings', { ...listingBody, title: 'The coming days' }, host);
    const listingId = made.result!.id;
    const archived = (await command('POST', '/listings', listingBody, host)).result!.id;
    expect((await command('POST', `/listings/${archived}/archive`, undefined, host)).status).toBe('SUCCESS');

    const body = (await dashboard('/hosts/me/day', host)).body as {
      coming: { listings: { listingId: string; title: string; nights: string[] }[] };
    };
    expect(body.coming.listings.map(each => [each.listingId, each.title])).toEqual([[listingId, 'The coming days']]);
    expect(body.coming.listings[0].nights).toEqual(Array(14).fill('free'));
  });
});
