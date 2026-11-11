import { createApplication, Application } from '../app';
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
const RATINGS = { cleanliness: 5, accuracy: 4, communication: 3 };
const COMMENT = 'Clean, quiet and exactly as shown.';

interface Account {
  id: string;
  email: string;
  token: string;
}

interface Review {
  id: string;
  bookingId: string;
  authorId: string;
  cleanliness: number;
  accuracy: number;
  communication: number;
  comment: string;
  createdAt: string;
  reply: { text: string; createdAt: string } | null;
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
async function startAt(offsetDays: number, settings: Record<string, unknown> = {}): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    jobsIntervalSeconds: 60,
    clockOffsetDays: offsetDays,
    ...settings,
  });
  await app.start(0);
  started.push(app);
  return app;
}

/** Stops the server and starts it again on the same database, with the clock moved to `offsetDays`: as a later start with an offset does. */
async function moveClock(app: Application, offsetDays: number, settings: Record<string, unknown> = {}) {
  const index = started.indexOf(app);
  if (index < 0) {
    throw new Error('the server was already stopped');
  }
  started.splice(index, 1);
  await app.stop();
  return startAt(offsetDays, settings);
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

async function published(app: Application, host: Account, title = DESCRIPTION.title): Promise<string> {
  const created = await send(app, 'POST', '/listings', { ...DESCRIPTION, title }, host.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, host.token)).status).toBe(200);
  return id;
}

/**
 * Books a three-night stay of the listing, whose check-in is `checkInDays` days after today, and answers the booking's id. With its
 * `host`, the stay is declared paid by the host: an unpaid stay lapses at its deadline, and a lapsed stay is not reviewed.
 */
async function bookStay(
  app: Application,
  guest: Account,
  listingId: string,
  checkInDays: number,
  host?: Account,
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
  if (host !== undefined) {
    expect((await send(app, 'POST', `/bookings/${bookingId}/declare-paid`, undefined, host.token)).status).toBe(200);
  }
  return bookingId;
}

/** A host with a published listing, and a traveller with one three-night stay of it, checking in tomorrow (checking out on day 4). */
async function oneStay(app: Application) {
  const host = await account(app, 'host@example.com', ['host']);
  const guest = await account(app, 'traveller@example.com', ['traveller']);
  const listingId = await published(app, host);
  const bookingId = await bookStay(app, guest, listingId, 1, host);
  return { host, guest, listingId, bookingId };
}

function reviewBody(overrides: Record<string, unknown> = {}) {
  return { ...RATINGS, comment: COMMENT, ...overrides };
}

async function writeReview(
  app: Application,
  bookingId: string,
  token: string,
  body: Record<string, unknown> = reviewBody(),
) {
  return send(app, 'POST', `/bookings/${bookingId}/review`, body, token);
}

/** The traveller's review of a booking as `token` reads it on the booking. */
async function travellerReviewOf(app: Application, bookingId: string, token: string): Promise<Review | null> {
  const read = await send(app, 'GET', `/bookings/${bookingId}/reviews`, undefined, token);
  expect(read.status).toBe(200);
  return ((await read.json()) as { traveller: Review | null }).traveller;
}

async function reviewsOfListing(app: Application, listingId: string, token?: string): Promise<Review[]> {
  const read = await send(app, 'GET', `/listings/${listingId}/reviews`, undefined, token);
  expect(read.status).toBe(200);
  return (await read.json()) as Review[];
}

describe('writing a review', () => {
  it('is written by the traveller of a stay the day after its check-out, and answers its id', async () => {
    const app = await startAt(0);
    const { guest, bookingId } = await oneStay(app);
    // Checked out on day 4; on day 5 the review window is open for its first day.
    const later = await moveClock(app, 5);

    const written = await writeReview(later, bookingId, guest.token);
    expect(written.status).toBe(201);
    expect(Object.keys((await written.json()) as object)).toEqual(['id']);

    const review = await travellerReviewOf(later, bookingId, guest.token);
    expect(review).toEqual({
      id: expect.any(String),
      bookingId,
      authorId: guest.id,
      ...RATINGS,
      comment: COMMENT,
      createdAt: expect.any(String),
      reply: null,
    });
    // The time it was written is OpenStay's: the machine's day moved by the offset.
    expect(review!.createdAt.slice(0, 10)).toBe(daysFromToday(5));
  });

  it('is refused for a stay that has not taken place, on its check-out day or before', async () => {
    const app = await startAt(0);
    const { guest, bookingId } = await oneStay(app);
    const onCheckOut = await moveClock(app, 4);
    expect((await writeReview(onCheckOut, bookingId, guest.token)).status).toBe(409);
    const before = await moveClock(onCheckOut, 0);
    expect((await writeReview(before, bookingId, guest.token)).status).toBe(409);
  });

  it('is written up to 14 days after check-out, the last day of the window', async () => {
    const app = await startAt(0);
    const { guest, bookingId } = await oneStay(app);
    const lastDay = await moveClock(app, 18);
    expect((await writeReview(lastDay, bookingId, guest.token)).status).toBe(201);
  });

  it('is refused from the 15th day after check-out', async () => {
    const app = await startAt(0);
    const { guest, bookingId } = await oneStay(app);
    const late = await moveClock(app, 19);
    expect((await writeReview(late, bookingId, guest.token)).status).toBe(409);
    expect(await travellerReviewOf(late, bookingId, guest.token)).toBeNull();
  });

  it('is refused to anyone but the traveller: 403 to the host, 404 to a stranger, 401 when not signed in', async () => {
    const app = await startAt(0);
    const { host, bookingId } = await oneStay(app);
    const stranger = await account(app, 'stranger@example.com', ['traveller']);
    const later = await moveClock(app, 5);
    expect((await writeReview(later, bookingId, host.token)).status).toBe(403);
    expect((await writeReview(later, bookingId, stranger.token)).status).toBe(404);
    expect((await send(later, 'POST', `/bookings/${bookingId}/review`, reviewBody())).status).toBe(401);
  });

  it('is refused for a stay that was cancelled', async () => {
    const app = await startAt(0);
    const { guest, bookingId } = await oneStay(app);
    expect((await send(app, 'POST', `/bookings/${bookingId}/cancel`, undefined, guest.token)).status).toBe(200);
    const later = await moveClock(app, 5);
    expect((await writeReview(later, bookingId, guest.token)).status).toBe(409);
  });

  it('is refused for a request still waiting for its host', async () => {
    const app = await startAt(0, { bookingRequestTtlSeconds: 30 * 86_400 });
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, host);
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, host.token)).status,
    ).toBe(200);
    const bookingId = await bookStay(app, guest, listingId, 1);
    const later = await moveClock(app, 5, { bookingRequestTtlSeconds: 30 * 86_400 });
    const booking = (await (await send(later, 'GET', `/bookings/${bookingId}`, undefined, guest.token)).json()) as {
      status: string;
    };
    expect(booking.status).toBe('requested');
    expect((await writeReview(later, bookingId, guest.token)).status).toBe(409);
  });

  it('is refused for a stay that lapsed: confirmed, but its payment was not made by its deadline', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, host);
    // Not declared paid: due its payment an hour after booking, and unpaid by check-out.
    const bookingId = await bookStay(app, guest, listingId, 1);
    const later = await moveClock(app, 5);
    // The sweep the restarted server runs at once stores the lapse; the read shows it once stored.
    let status = '';
    for (let tries = 0; tries < 40 && status !== 'lapsed'; tries++) {
      await new Promise(resolve => setTimeout(resolve, 50));
      const booking = (await (await send(later, 'GET', `/bookings/${bookingId}`, undefined, guest.token)).json()) as {
        status: string;
      };
      status = booking.status;
    }
    expect(status).toBe('lapsed');
    expect((await writeReview(later, bookingId, guest.token)).status).toBe(409);
  });

  it('is written once: a second review is refused, and the first one stands', async () => {
    const app = await startAt(0);
    const { guest, bookingId } = await oneStay(app);
    const later = await moveClock(app, 5);
    expect((await writeReview(later, bookingId, guest.token)).status).toBe(201);
    const second = await writeReview(
      later,
      bookingId,
      guest.token,
      reviewBody({ comment: 'A different and longer comment.' }),
    );
    expect(second.status).toBe(409);
    expect((await travellerReviewOf(later, bookingId, guest.token))!.comment).toBe(COMMENT);
  });

  it('given at the same moment to two servers, is written once: the other is refused', async () => {
    const app = await startAt(0);
    const { guest, bookingId } = await oneStay(app);
    const later = await moveClock(app, 5);
    const other = await startAt(5);
    const answers = await Promise.all([
      writeReview(later, bookingId, guest.token, reviewBody({ comment: 'The first of the two reviews.' })),
      writeReview(other, bookingId, guest.token, reviewBody({ comment: 'The second of the two reviews.' })),
    ]);
    expect(answers.map(answer => answer.status).sort()).toEqual([201, 409]);
    const review = await travellerReviewOf(later, bookingId, guest.token);
    expect(review).not.toBeNull();
  });

  it('checks the ratings and the comment: a review whose rating is out of range or missing is refused, and nothing is written', async () => {
    const app = await startAt(0);
    const { guest, bookingId } = await oneStay(app);
    const later = await moveClock(app, 5);
    const refused = [
      { ...RATINGS, cleanliness: 0 },
      { ...RATINGS, cleanliness: 6 },
      { ...RATINGS, accuracy: 2.5 },
      { cleanliness: 5, accuracy: 4, comment: COMMENT },
    ];
    for (const body of refused) {
      expect((await writeReview(later, bookingId, guest.token, body)).status).toBe(400);
    }
    expect(await travellerReviewOf(later, bookingId, guest.token)).toBeNull();
    expect((await writeReview(later, bookingId, guest.token, reviewBody({ comment: 'x'.repeat(20) }))).status).toBe(
      201,
    );
  });

  it('takes a comment of 2,000 characters, and ratings of 1 and of 5', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, host);
    const bookingId = await bookStay(app, guest, listingId, 1, host);
    const later = await moveClock(app, 5);
    const written = await writeReview(
      later,
      bookingId,
      guest.token,
      reviewBody({ cleanliness: 1, accuracy: 5, communication: 1, comment: 'x'.repeat(2000) }),
    );
    expect(written.status).toBe(201);
    const review = await travellerReviewOf(later, bookingId, guest.token);
    expect(review).toMatchObject({ cleanliness: 1, accuracy: 5, communication: 1 });
    expect(review!.comment).toHaveLength(2000);
  });
});

describe('reading a review', () => {
  it('is read by its author at once, and by anyone else who sees the booking only once it is published', async () => {
    const app = await startAt(0);
    const { host, guest, bookingId, listingId } = await oneStay(app);
    const written = await moveClock(app, 5);
    expect((await writeReview(written, bookingId, guest.token)).status).toBe(201);

    expect((await travellerReviewOf(written, bookingId, guest.token))!.comment).toBe(COMMENT);
    expect(await travellerReviewOf(written, bookingId, host.token)).toBeNull();
    expect(await reviewsOfListing(written, listingId)).toEqual([]);

    // On day 14 after check-out the window is still open: not yet published.
    const lastDay = await moveClock(written, 18);
    expect(await travellerReviewOf(lastDay, bookingId, host.token)).toBeNull();
    expect(await reviewsOfListing(lastDay, listingId)).toEqual([]);

    // On day 15 it has closed: published, for the host and for anyone who sees the listing.
    const closed = await moveClock(lastDay, 19);
    expect((await travellerReviewOf(closed, bookingId, host.token))!.comment).toBe(COMMENT);
    const listed = await reviewsOfListing(closed, listingId);
    expect(listed.map(review => review.comment)).toEqual([COMMENT]);
  });

  it('is not read by a stranger on the booking, who gets a 404', async () => {
    const app = await startAt(0);
    const { guest, bookingId } = await oneStay(app);
    const stranger = await account(app, 'stranger@example.com', ['traveller']);
    const written = await moveClock(app, 5);
    expect((await writeReview(written, bookingId, guest.token)).status).toBe(201);
    const closed = await moveClock(written, 19);
    expect((await send(closed, 'GET', `/bookings/${bookingId}/reviews`, undefined, stranger.token)).status).toBe(404);
  });

  it('lists a listing’s published reviews, the most recently written first', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, host);
    // Two stays: the first checks out on day 4, the second on day 8.
    const first = await bookStay(app, guest, listingId, 1, host);
    const second = await bookStay(app, guest, listingId, 5, host);

    // On day 9 both have checked out, and both reviews are written; neither is published yet.
    const onNine = await moveClock(app, 9);
    expect(
      (await writeReview(onNine, first, guest.token, reviewBody({ comment: 'The first stay, reviewed.' }))).status,
    ).toBe(201);
    expect(
      (await writeReview(onNine, second, guest.token, reviewBody({ comment: 'The second stay, reviewed.' }))).status,
    ).toBe(201);
    expect(await reviewsOfListing(onNine, listingId)).toEqual([]);

    // On day 19 the first has closed its window, the second not yet.
    const onNineteen = await moveClock(onNine, 19);
    expect((await reviewsOfListing(onNineteen, listingId)).map(review => review.comment)).toEqual([
      'The first stay, reviewed.',
    ]);

    // On day 23 both have closed: the second, written later, comes first.
    const onTwentyThree = await moveClock(onNineteen, 23);
    expect((await reviewsOfListing(onTwentyThree, listingId)).map(review => review.comment)).toEqual([
      'The second stay, reviewed.',
      'The first stay, reviewed.',
    ]);
  });

  it('gives a listing nobody may see no reviews: 404 for a draft, and for an unknown listing', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const created = await send(app, 'POST', '/listings', DESCRIPTION, host.token);
    const draftId = ((await created.json()) as { id: string }).id;
    expect((await send(app, 'GET', `/listings/${draftId}/reviews`)).status).toBe(404);
    expect((await send(app, 'GET', '/listings/no-such-listing/reviews')).status).toBe(404);
  });
});
