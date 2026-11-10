import { createApplication, Application } from '../app';
import { ratingOf } from './ratings';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const DAY_MS = 86_400_000;
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};
const COMMENT = 'Clean, quiet and exactly as shown.';

interface Account {
  id: string;
  email: string;
  token: string;
}

interface Rating {
  cleanliness: number;
  accuracy: number;
  communication: number;
  overall: number;
  count: number;
}

let databaseUrl: string;
const started: Application[] = [];

beforeEach(async () => {
  databaseUrl = await testDatabase();
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
});

/** The date `days` after the machine's today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

/** A server on the database, with OpenStay's clock moved `offsetDays` days from the machine's. */
async function startAt(offsetDays: number): Promise<Application> {
  const app = await createApplication({ databaseUrl, jobsIntervalSeconds: 60, clockOffsetDays: offsetDays });
  await app.start(0);
  started.push(app);
  return app;
}

/** Stops the server and starts it again on the same database, with the clock moved to `offsetDays`. */
async function moveClock(app: Application, offsetDays: number): Promise<Application> {
  const index = started.indexOf(app);
  if (index < 0) {
    throw new Error('the server was already stopped');
  }
  started.splice(index, 1);
  await app.stop();
  return startAt(offsetDays);
}

async function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return fetch(`${app.address}/${app.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  const { token } = (await signedIn.json()) as { token: string };
  return { id, email, token };
}

async function published(app: Application, host: Account, body: Record<string, unknown> = {}): Promise<string> {
  const created = await send(app, 'POST', '/listings', { ...DESCRIPTION, ...body }, host.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, host.token)).status).toBe(200);
  return id;
}

/**
 * Books a three-night stay of the listing, checking in `checkInDays` days after today (so checking out `checkInDays + 3` days
 * after it), and answers the booking's id. The host declares it paid, so the stay does not lapse.
 */
async function bookStay(
  app: Application,
  guest: Account,
  host: Account,
  listingId: string,
  checkInDays: number,
): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(checkInDays), checkOut: daysFromToday(checkInDays + 3), guests: 2 },
    guest.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const booked = await send(app, 'POST', '/bookings', { quoteId }, guest.token);
  expect(booked.status).toBe(201);
  const bookingId = ((await booked.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/bookings/${bookingId}/declare-paid`, undefined, host.token)).status).toBe(200);
  return bookingId;
}

/** The traveller's review of a stay, with the ratings given. */
async function travellerReviews(
  app: Application,
  guest: Account,
  bookingId: string,
  ratings: [number, number, number],
): Promise<void> {
  const [cleanliness, accuracy, communication] = ratings;
  const written = await send(
    app,
    'POST',
    `/bookings/${bookingId}/review`,
    { cleanliness, accuracy, communication, comment: COMMENT },
    guest.token,
  );
  expect(written.status).toBe(201);
}

/** The host's review of the traveller of a stay. */
async function guestReviews(app: Application, host: Account, bookingId: string, rating = 5): Promise<void> {
  const written = await send(
    app,
    'POST',
    `/bookings/${bookingId}/guest-review`,
    { rating, comment: COMMENT },
    host.token,
  );
  expect(written.status).toBe(201);
}

/** The rating a listing shows on its own page, as anyone reads it. */
async function listingRating(app: Application, listingId: string, token?: string): Promise<Rating | null> {
  const read = await send(app, 'GET', `/listings/${listingId}`, undefined, token);
  expect(read.status).toBe(200);
  return ((await read.json()) as { rating: Rating | null }).rating;
}

/** The listings a search finds in Lisbon, each with its rating, in the order the search gives them. */
async function searchRatings(app: Application): Promise<Array<{ id: string; rating: Rating | null }>> {
  const found = await send(app, 'GET', '/listings?city=Lisbon');
  expect(found.status).toBe(200);
  return ((await found.json()) as Array<{ id: string; rating: Rating | null }>).map(({ id, rating }) => ({
    id,
    rating,
  }));
}

async function hostRating(app: Application, hostId: string, token?: string) {
  return send(app, 'GET', `/hosts/${hostId}/rating`, undefined, token);
}

describe('the rounding of a rating', () => {
  it('rounds each criterion half up to one decimal: 4.25 is 4.3, and 3.75 is 3.8', () => {
    expect(ratingOf({ count: 4, cleanliness: 17, accuracy: 17, communication: 15 })).toEqual({
      cleanliness: 4.3,
      accuracy: 4.3,
      communication: 3.8,
      overall: 4.1,
      count: 4,
    });
  });

  it('takes the overall from the three rounded averages, not from the unrounded ones', () => {
    // Rounded, the criteria are 4.0, 4.0 and 4.3, whose mean is 4.1; unrounded (4.04, 4.04 and 4.25) it would be 4.2.
    expect(ratingOf({ count: 100, cleanliness: 404, accuracy: 404, communication: 425 })?.overall).toBe(4.1);
  });

  it('gives a whole average as a whole number with one decimal, and no rating without a review', () => {
    expect(ratingOf({ count: 2, cleanliness: 10, accuracy: 8, communication: 6 })).toEqual({
      cleanliness: 5,
      accuracy: 4,
      communication: 3,
      overall: 4,
      count: 2,
    });
    expect(ratingOf({ count: 0, cleanliness: 0, accuracy: 0, communication: 0 })).toBeNull();
  });
});

describe('the rating of a listing', () => {
  it('is null for a listing with no published review, on its page and in a search that finds it', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const listingId = await published(app, host);

    expect(await listingRating(app, listingId)).toBeNull();
    expect(await searchRatings(app)).toEqual([{ id: listingId, rating: null }]);
  });

  it('averages each criterion over its published reviews, and counts them', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, host);
    // Four stays, checking out on days 4, 8, 12 and 16. On day 17 every window is open, and each stay is reviewed then.
    const ratings: Array<[number, number, number]> = [
      [5, 4, 3],
      [4, 4, 4],
      [4, 4, 4],
      [4, 5, 4],
    ];
    const bookings: string[] = [];
    for (const index of ratings.keys()) {
      bookings.push(await bookStay(app, guest, host, listingId, 1 + 4 * index));
    }
    const reviewed = await moveClock(app, 17);
    for (const [index, criteria] of ratings.entries()) {
      await travellerReviews(reviewed, guest, bookings[index], criteria);
      await guestReviews(reviewed, host, bookings[index]);
    }

    expect(await listingRating(reviewed, listingId)).toEqual({
      cleanliness: 4.3,
      accuracy: 4.3,
      communication: 3.8,
      overall: 4.1,
      count: 4,
    });
  });
});

describe('what counts toward a rating', () => {
  it('leaves out a review its author alone may read, until the host has written the guest review too', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, host);
    const bookingId = await bookStay(app, guest, host, listingId, 1);
    // Checked out on day 4: on day 5 the traveller writes the review, and the host has not yet written the guest's.
    const later = await moveClock(app, 5);
    await travellerReviews(later, guest, bookingId, [5, 5, 5]);

    expect(await listingRating(later, listingId)).toBeNull();
    expect(await searchRatings(later)).toEqual([{ id: listingId, rating: null }]);

    // The host's review completes the pair: the review is published at once, with no clock moved.
    await guestReviews(later, host, bookingId);
    expect(await listingRating(later, listingId)).toEqual({
      cleanliness: 5,
      accuracy: 5,
      communication: 5,
      overall: 5,
      count: 1,
    });
  });

  it('shows a review once its window closes, on a server started with a later clock offset', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, host);
    const bookingId = await bookStay(app, guest, host, listingId, 1);
    const onDay5 = await moveClock(app, 5);
    await travellerReviews(onDay5, guest, bookingId, [3, 3, 3]);
    expect(await listingRating(onDay5, listingId)).toBeNull();

    // Day 19: the stay checked out on day 4, so its window (14 days after check-out) has closed without the host's review.
    const onDay19 = await moveClock(onDay5, 19);
    expect(await listingRating(onDay19, listingId)).toEqual({
      cleanliness: 3,
      accuracy: 3,
      communication: 3,
      overall: 3,
      count: 1,
    });
  });

  it('leaves out a host review of a guest: it rates the guest, and counts for no listing and no host', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, host);
    const bookingId = await bookStay(app, guest, host, listingId, 1);
    // Checked out on day 4: the host writes the guest's review on day 5. The traveller never writes one, and the window closes.
    const onDay5 = await moveClock(app, 5);
    await guestReviews(onDay5, host, bookingId, 1);
    const later = await moveClock(onDay5, 19);

    expect(await listingRating(later, listingId)).toBeNull();
    const rating = await hostRating(later, host.id);
    expect(await rating.json()).toEqual({ overall: null, count: 0 });
  });
});

describe('the rating of a host', () => {
  it('is computed over all the published reviews of its listings together, not as an average of their ratings', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const first = await published(app, host, { title: 'Loft one' });
    const second = await published(app, host, { title: 'Loft two' });
    const firstStay = await bookStay(app, guest, host, first, 1);
    const secondStays: string[] = [];
    for (const day of [5, 9, 13]) {
      secondStays.push(await bookStay(app, guest, host, second, day));
    }
    // One listing rated 5 on every criterion, the other rated 1 three times: the host's clean average is (5 + 1 + 1 + 1) / 4 = 2,
    // not the mean of 5 and 1, which is 3.
    const later = await moveClock(app, 17);
    await travellerReviews(later, guest, firstStay, [5, 5, 5]);
    await guestReviews(later, host, firstStay);
    for (const bookingId of secondStays) {
      await travellerReviews(later, guest, bookingId, [1, 1, 1]);
      await guestReviews(later, host, bookingId);
    }

    const read = await hostRating(later, host.id);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({ overall: 2, count: 4 });
  });

  it('counts the reviews of a listing whatever its state, suspended or archived included', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, host);
    const bookingId = await bookStay(app, guest, host, listingId, 1);
    const later = await moveClock(app, 5);
    await travellerReviews(later, guest, bookingId, [4, 4, 4]);
    await guestReviews(later, host, bookingId);
    expect((await send(later, 'POST', `/listings/${listingId}/suspend`, undefined, host.token)).status).toBe(200);
    expect((await send(later, 'POST', `/listings/${listingId}/archive`, undefined, host.token)).status).toBe(200);

    expect(await (await hostRating(later, host.id)).json()).toEqual({ overall: 4, count: 1 });
  });

  it('is overall null and count 0 for a host with no published review, and anyone reads it', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);

    // Signed out, with no token: the host's rating is read by anyone.
    const read = await hostRating(app, host.id);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({ overall: null, count: 0 });
  });

  it('leaves out a review that is not published yet', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, host);
    const bookingId = await bookStay(app, guest, host, listingId, 1);
    const later = await moveClock(app, 5);
    await travellerReviews(later, guest, bookingId, [5, 5, 5]);

    expect(await (await hostRating(later, host.id)).json()).toEqual({ overall: null, count: 0 });
  });

  it('is answered 404 for an id no account has', async () => {
    const app = await startAt(0);
    const response = await hostRating(app, '00000000-0000-0000-0000-000000000000');
    expect(response.status).toBe(404);
  });
});

describe('the order of a search', () => {
  it('keeps the order of the search, cheapest first, whatever the ratings are', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const dear = await published(app, host, { title: 'Dear', nightlyPrice: 15000 });
    const cheap = await published(app, host, { title: 'Cheap', nightlyPrice: 9000 });
    // The dear listing is reviewed well, the cheap one not at all: the cheap one is still found first.
    const bookingId = await bookStay(app, guest, host, dear, 1);
    const later = await moveClock(app, 5);
    await travellerReviews(later, guest, bookingId, [5, 5, 5]);
    await guestReviews(later, host, bookingId);

    expect(await searchRatings(later)).toEqual([
      { id: cheap, rating: null },
      {
        id: dear,
        rating: { cleanliness: 5, accuracy: 5, communication: 5, overall: 5, count: 1 },
      },
    ]);
  });
});

/** The listings a search of Lisbon finds, with these query fields added, and the `X-Order` header it answers. */
async function rankedSearch(app: Application, query: Record<string, string> = {}) {
  const text = new URLSearchParams({ city: 'Lisbon', ...query }).toString();
  const found = await send(app, 'GET', `/listings?${text}`);
  expect(found.status).toBe(200);
  const listings = (await found.json()) as Array<{ id: string; rating: Rating | null }>;
  return { order: found.headers.get('X-Order'), listings };
}

describe('sorting by rating', () => {
  it('gives the highest overall first, then the unrated, each group in the order a search gives without a sort', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const cheapest = await published(app, host, { title: 'Cheapest', nightlyPrice: 8000 });
    const four = await published(app, host, { title: 'Four', nightlyPrice: 9000 });
    const five = await published(app, host, { title: 'Five', nightlyPrice: 10000 });
    const unrated = await published(app, host, { title: 'Unrated', nightlyPrice: 11000 });
    const fiveToo = await published(app, host, { title: 'Five too', nightlyPrice: 12000 });
    // Three reviewed stays, checking in on days 1, 5 and 9; the reviews are written on day 17, when every window is open.
    const stays: Array<[string, number, [number, number, number]]> = [
      [four, 1, [4, 4, 4]],
      [five, 5, [5, 5, 5]],
      [fiveToo, 9, [5, 5, 5]],
    ];
    const bookings: string[] = [];
    for (const [listingId, day] of stays) {
      bookings.push(await bookStay(app, guest, host, listingId, day));
    }
    const later = await moveClock(app, 17);
    for (const [index, [, , criteria]] of stays.entries()) {
      await travellerReviews(later, guest, bookings[index], criteria);
      await guestReviews(later, host, bookings[index]);
    }

    const sorted = await rankedSearch(later, { sort: 'rating' });
    expect(sorted.order).toBe('rating');
    expect(sorted.listings.map(listing => listing.id)).toEqual([five, fiveToo, four, cheapest, unrated]);
    expect(sorted.listings.find(listing => listing.id === four)?.rating).toEqual({
      cleanliness: 4,
      accuracy: 4,
      communication: 4,
      overall: 4,
      count: 1,
    });

    const byDefault = await rankedSearch(later);
    expect(byDefault.order).toBe('default');
    expect(byDefault.listings.map(listing => listing.id)).toEqual([cheapest, four, five, unrated, fiveToo]);
  });

  it('finds the same listings with the same fields whatever the sort, and the filters apply to both', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const cheapest = await published(app, host, { title: 'Cheapest', nightlyPrice: 8000 });
    const four = await published(app, host, { title: 'Four', nightlyPrice: 9000 });
    const dear = await published(app, host, { title: 'Dear', nightlyPrice: 15000 });
    const bookingId = await bookStay(app, guest, host, four, 1);
    const later = await moveClock(app, 17);
    await travellerReviews(later, guest, bookingId, [4, 4, 4]);
    await guestReviews(later, host, bookingId);

    const byId = (listings: Array<{ id: string }>) => [...listings].sort((a, b) => a.id.localeCompare(b.id));
    const everything = await rankedSearch(later);
    const ranked = await rankedSearch(later, { sort: 'rating' });
    expect(byId(ranked.listings)).toEqual(byId(everything.listings));
    expect(ranked.listings.map(listing => listing.id)).toEqual([four, cheapest, dear]);

    // The price filter leaves out the dear listing, whatever the sort; the rest keep the order of each sort.
    const cheaper = await rankedSearch(later, { maxPrice: '10000' });
    const cheaperRanked = await rankedSearch(later, { maxPrice: '10000', sort: 'rating' });
    expect(cheaper.listings.map(listing => listing.id)).toEqual([cheapest, four]);
    expect(cheaperRanked.listings.map(listing => listing.id)).toEqual([four, cheapest]);
    expect(byId(cheaperRanked.listings)).toEqual(byId(cheaper.listings));
  });

  it('answers the default order with X-Order default, whether sort is left out or given as default', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    await published(app, host, { title: 'Dear', nightlyPrice: 15000 });
    await published(app, host, { title: 'Cheap', nightlyPrice: 9000 });

    const omitted = await rankedSearch(app);
    const explicit = await rankedSearch(app, { sort: 'default' });
    expect(omitted.order).toBe('default');
    expect(explicit.order).toBe('default');
    expect(explicit.listings).toEqual(omitted.listings);
    expect(omitted.listings.map(listing => listing.id)).toHaveLength(2);
  });

  it.each(['price', 'Rating', 'rating,default', ''])('refuses sort=%s with 400', async sort => {
    const app = await startAt(0);
    const response = await send(app, 'GET', `/listings?city=Lisbon&sort=${encodeURIComponent(sort)}`);
    expect(response.status).toBe(400);
  });

  it('refuses a sort given twice with 400', async () => {
    const app = await startAt(0);
    const response = await send(app, 'GET', '/listings?city=Lisbon&sort=rating&sort=rating');
    expect(response.status).toBe(400);
  });

  it('moves a listing up the rating order once a review of it is published, from the next search on', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const first = await published(app, host, { title: 'First', nightlyPrice: 9000 });
    const second = await published(app, host, { title: 'Second', nightlyPrice: 12000 });
    const bookingId = await bookStay(app, guest, host, second, 1);
    const later = await moveClock(app, 17);
    // Neither listing is rated yet, so the unrated are in the order of a search: the cheaper first.
    expect((await rankedSearch(later, { sort: 'rating' })).listings.map(listing => listing.id)).toEqual([
      first,
      second,
    ]);

    await travellerReviews(later, guest, bookingId, [5, 5, 5]);
    await guestReviews(later, host, bookingId);
    expect((await rankedSearch(later, { sort: 'rating' })).listings.map(listing => listing.id)).toEqual([
      second,
      first,
    ]);
  });
});
