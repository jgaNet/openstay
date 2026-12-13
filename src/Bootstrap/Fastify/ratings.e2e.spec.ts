import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A listing's and a host's rating come from the published traveller's reviews, and from nothing else (ADR 61). A stay's reviews are
 * published together, when both are written or the window closes (ADR 60): the servers are restarted on the same database with a later
 * `CLOCK_OFFSET_DAYS`, which is how a stay takes place and how a window closes.
 */
const YEAR_SECONDS = 365 * 24 * 60 * 60;
const COMMENT = 'The flat was clean and the host answered every question at once.';

let databaseUrl: string;
let app: FastifyApplication;
let api: string;

async function start(clockOffsetDays: number) {
  app = await createApplication({ databaseUrl, clockOffsetDays, paymentTtlSeconds: YEAR_SECONDS });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
}

beforeAll(async () => {
  databaseUrl = await createEphemeralUrl();
});
afterEach(() => app.stop());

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
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

type Person = { token: string; id: string };

async function account(email: string, roles: string[]): Promise<Person> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

/** The Port Ouvert day `days` after the machine's today, as the server reads days (UTC). */
function day(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

async function listing(token: string): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      token,
    )
  ).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

async function book(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
  const accepted = await request('POST', '/bookings', { quoteId }, token);
  expect(accepted.status).toBe(202);
  return (await settled(((await accepted.json()) as { operationId: string }).operationId, token)).result!.id;
}

type Rating = { cleanliness: number; accuracy: number; communication: number; overall: number; count: number } | null;

async function listingRating(listingId: string, token?: string): Promise<Rating> {
  const view = (await (await request('GET', `/listings/${listingId}`, undefined, token)).json()) as { rating: Rating };
  return view.rating;
}

async function searchedRating(listingId: string): Promise<Rating> {
  const found = (await (await request('GET', '/listings?city=Lisbon')).json()) as { id: string; rating: Rating }[];
  return found.find(each => each.id === listingId)?.rating ?? null;
}

async function hostRating(hostId: string): Promise<unknown> {
  return (await (await request('GET', `/hosts/${hostId}/rating`)).json()) as unknown;
}

describe('Reviews → Listings, Booking and hosts (ratings)', () => {
  it('rates a listing and its host from the published traveller’s reviews only, as their windows close', async () => {
    // Two stays of the traveller at one listing: A checks out on day +3, B on day +7. Both are booked on the machine's day.
    await start(0);
    const host = await account('ratings-host-1@example.com', ['host']);
    const traveller = await account('ratings-traveller-1@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const stayA = await book(traveller.token, listingId, day(1), day(3));
    const stayB = await book(traveller.token, listingId, day(5), day(7));
    await app.stop();

    // On day +4, A took place and both of its reviews are written: it is published at once. A host's review of the guest rates the
    // guest and counts for nothing here, so the rating is the traveller's alone: 5, 4 and 5 make 4.7 overall.
    await start(4);
    expect(
      (
        await command(
          'POST',
          `/bookings/${stayA}/review`,
          { cleanliness: 5, accuracy: 4, communication: 5, comment: COMMENT },
          traveller.token,
        )
      ).status,
    ).toBe('SUCCESS');
    expect(
      (await command('POST', `/bookings/${stayA}/guest-review`, { rating: 3, comment: COMMENT }, host.token)).status,
    ).toBe('SUCCESS');
    const published = { cleanliness: 5, accuracy: 4, communication: 5, overall: 4.7, count: 1 };
    expect(await listingRating(listingId)).toEqual(published);
    expect(await listingRating(listingId, traveller.token)).toEqual(published);
    expect(await searchedRating(listingId)).toEqual(published);
    expect(await hostRating(host.id)).toEqual({ overall: 4.7, count: 1 });
    // A host with no listing is answered as having none; an id no account has is not found.
    expect(await hostRating(traveller.id)).toEqual({ overall: null, count: 0 });
    expect((await request('GET', '/hosts/no-such-account/rating')).status).toBe(404);
    await app.stop();

    // On day +8, B took place and the traveller alone has written: its window is open, so it counts for nothing yet.
    await start(8);
    expect(
      (
        await command(
          'POST',
          `/bookings/${stayB}/review`,
          { cleanliness: 1, accuracy: 1, communication: 1, comment: COMMENT },
          traveller.token,
        )
      ).status,
    ).toBe('SUCCESS');
    expect(await listingRating(listingId)).toEqual(published);
    expect(await hostRating(host.id)).toEqual({ overall: 4.7, count: 1 });
    await app.stop();

    // On day +22, B's window has closed: its review is published with no one acting. Two reviews now average to 3.0, 2.5 and 3.0,
    // whose overall is 2.8 (the average of the three rounded averages).
    await start(22);
    const twoReviews = { cleanliness: 3, accuracy: 2.5, communication: 3, overall: 2.8, count: 2 };
    expect(await listingRating(listingId)).toEqual(twoReviews);
    expect(await searchedRating(listingId)).toEqual(twoReviews);
    expect(await hostRating(host.id)).toEqual({ overall: 2.8, count: 2 });
  });
});

describe('Accounts → Reviews', () => {
  it('finds a host made through the API by the id that account was answered with', async () => {
    await start(0);
    const host = await account('ratings-accounts-host-1@example.com', ['host']);

    // Reviews answers the rating of the id Accounts gave the account: 200, with no review yet, not a 404.
    const answered = await request('GET', `/hosts/${host.id}/rating`);
    expect(answered.status).toBe(200);
    expect(await answered.json()).toEqual({ overall: null, count: 0 });
  });
});

describe('Listings → Reviews', () => {
  it('finds a listing made through the API by the id its request was answered with, once it is reviewed', async () => {
    await start(0);
    const host = await account('ratings-listings-host-1@example.com', ['host']);
    const traveller = await account('ratings-listings-traveller-1@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const stay = await book(traveller.token, listingId, day(1), day(3));
    await app.stop();

    await start(4);
    expect(
      (
        await command(
          'POST',
          `/bookings/${stay}/review`,
          { cleanliness: 4, accuracy: 4, communication: 4, comment: COMMENT },
          traveller.token,
        )
      ).status,
    ).toBe('SUCCESS');
    expect(
      (await command('POST', `/bookings/${stay}/guest-review`, { rating: 4, comment: COMMENT }, host.token)).status,
    ).toBe('SUCCESS');

    // Reviews finds the listing's published review by the very id Listings answered the listing with.
    const reviews = (await (await request('GET', `/listings/${listingId}/reviews`)).json()) as { bookingId: string }[];
    expect(reviews.map(review => review.bookingId)).toEqual([stay]);
  });
});

describe('Reviews → Booking', () => {
  it('finds a listing made through the API by its id in the search, with the rating its reviews give', async () => {
    await start(0);
    const host = await account('ratings-booking-host-1@example.com', ['host']);
    const traveller = await account('ratings-booking-traveller-1@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const stay = await book(traveller.token, listingId, day(1), day(3));
    await app.stop();

    // A review written in Reviews, about the listing made in Listings, is found by Booking's search under the same listing id.
    await start(4);
    expect(
      (
        await command(
          'POST',
          `/bookings/${stay}/review`,
          { cleanliness: 5, accuracy: 5, communication: 5, comment: COMMENT },
          traveller.token,
        )
      ).status,
    ).toBe('SUCCESS');
    expect(
      (await command('POST', `/bookings/${stay}/guest-review`, { rating: 5, comment: COMMENT }, host.token)).status,
    ).toBe('SUCCESS');
    const found = (await (await request('GET', '/listings?city=Lisbon')).json()) as { id: string; rating: Rating }[];
    expect(found.find(each => each.id === listingId)?.rating).toEqual({
      cleanliness: 5,
      accuracy: 5,
      communication: 5,
      overall: 5,
      count: 1,
    });
  });
});

describe('Booking → sort by rating', () => {
  it('sorts a search by rating when asked, unrated last, and says which order it is in (ADR 64)', async () => {
    await start(0);
    const host = await account('ratings-sort-host-1@example.com', ['host']);
    const traveller = await account('ratings-sort-traveller-1@example.com', ['traveller']);
    const rated5 = await listing(host.token);
    const rated3 = await listing(host.token);
    const unrated = await listing(host.token);
    const stay5 = await book(traveller.token, rated5, day(1), day(3));
    const stay3 = await book(traveller.token, rated3, day(1), day(3));
    await app.stop();

    // On day +4 both stays are reviewed in full: the listing of 5 is rated 5, the one of 3 is rated 3, and the third has no review.
    await start(4);
    for (const [stay, rating] of [
      [stay5, 5],
      [stay3, 3],
    ] as const) {
      expect(
        (
          await command(
            'POST',
            `/bookings/${stay}/review`,
            { cleanliness: rating, accuracy: rating, communication: rating, comment: COMMENT },
            traveller.token,
          )
        ).status,
      ).toBe('SUCCESS');
      expect(
        (await command('POST', `/bookings/${stay}/guest-review`, { rating: 5, comment: COMMENT }, host.token)).status,
      ).toBe('SUCCESS');
    }

    const sorted = await request('GET', '/listings?city=Lisbon&sort=rating');
    expect(sorted.status).toBe(200);
    expect(sorted.headers.get('x-order')).toBe('rating');
    const found = (await sorted.json()) as { id: string; rating: Rating }[];
    // Every rated listing comes before every unrated one, and the rated ones are in descending order of overall: a rank that
    // ascends along the answer means the order is the one asked.
    const rank = (rating: Rating) => (rating === null ? 1000 : -rating.overall);
    const ranks = found.map(each => rank(each.rating));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(found.map(each => each.id).filter(id => [rated5, rated3, unrated].includes(id))).toEqual([
      rated5,
      rated3,
      unrated,
    ]);

    const defaults = await request('GET', '/listings?city=Lisbon&sort=default');
    expect(defaults.status).toBe(200);
    expect(defaults.headers.get('x-order')).toBe('default');
    expect((await request('GET', '/listings?city=Lisbon')).headers.get('x-order')).toBe('default');

    expect((await request('GET', '/listings?city=Lisbon&sort=price')).status).toBe(400);
  });
});

describe('Reviews → Listings', () => {
  it('shows on a host’s page the rating of the listing a published review is of, found by that listing’s id', async () => {
    await start(0);
    const host = await account('ratings-host-page-host-1@example.com', ['host']);
    const traveller = await account('ratings-host-page-traveller-1@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const stay = await book(traveller.token, listingId, day(1), day(3));
    await app.stop();

    // Both reviews written: the traveller's is published at once, and the host's page shows the listing's rating from Reviews.
    await start(4);
    const reviewed = await command(
      'POST',
      `/bookings/${stay}/review`,
      { cleanliness: 5, accuracy: 4, communication: 5, comment: COMMENT },
      traveller.token,
    );
    expect(reviewed.status).toBe('SUCCESS');
    await command('POST', `/bookings/${stay}/guest-review`, { rating: 3, comment: COMMENT }, host.token);
    expect((await command('POST', '/host-pages', { name: 'rated-host-page' }, host.token)).status).toBe('SUCCESS');

    const page = (await (await request('GET', '/host-pages/rated-host-page')).json()) as {
      listings: { id: string; rating: { overall: number; count: number } | null }[];
    };
    expect(page.listings.find(each => each.id === listingId)?.rating).toEqual({ overall: 4.7, count: 1 });
  });
});
