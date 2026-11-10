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
const GUEST_COMMENT = 'The guest arrived on time and left the flat tidy.';
const REPLY = 'Thank you, the review is fair and the stay was as described.';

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
async function startAt(offsetDays: number): Promise<Application> {
  const app = await createApplication({ databaseUrl, jobsIntervalSeconds: 60, clockOffsetDays: offsetDays });
  await app.start(0);
  started.push(app);
  return app;
}

/** Stops the server and starts it again on the same database, with the clock moved to `offsetDays`. */
async function moveClock(app: Application, offsetDays: number) {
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

async function published(app: Application, host: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, host.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, host.token)).status).toBe(200);
  return id;
}

/**
 * Books a three-night stay of the listing, checking in `checkInDays` days after today, and answers the booking's id. With its
 * `host`, the stay is declared paid by the host: an unpaid stay lapses at its deadline, and a lapsed stay is not reviewed.
 */
async function bookStay(
  app: Application,
  guest: Account,
  listingId: string,
  checkInDays: number,
  host: Account,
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

/** A host with a published listing, and a traveller with one three-night stay of it, checking in tomorrow (checking out on day 4). */
async function oneStay(app: Application) {
  const host = await account(app, 'host@example.com', ['host']);
  const guest = await account(app, 'traveller@example.com', ['traveller']);
  const listingId = await published(app, host);
  const bookingId = await bookStay(app, guest, listingId, 1, host);
  return { host, guest, listingId, bookingId };
}

/** A host's organisation with a manager and a viewer in it, and a published listing moved into it. */
async function organisedListing(app: Application, host: Account) {
  const manager = await account(app, 'manager@example.com', ['host']);
  const viewer = await account(app, 'viewer@example.com', ['host']);
  const orgId = (
    (await (await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, host.token)).json()) as {
      id: string;
    }
  ).id;
  for (const [member, role] of [
    [manager, 'manager'],
    [viewer, 'viewer'],
  ] as const) {
    expect(
      (await send(app, 'POST', `/organisations/${orgId}/members`, { email: member.email, role }, host.token)).status,
    ).toBe(201);
  }
  return { manager, viewer, orgId };
}

function reviewBody(overrides: Record<string, unknown> = {}) {
  return { ...RATINGS, comment: COMMENT, ...overrides };
}

function guestReviewBody(overrides: Record<string, unknown> = {}) {
  return { rating: 4, comment: GUEST_COMMENT, ...overrides };
}

async function writeReview(app: Application, bookingId: string, token: string) {
  return send(app, 'POST', `/bookings/${bookingId}/review`, reviewBody(), token);
}

async function writeGuestReview(app: Application, bookingId: string, token: string) {
  return send(app, 'POST', `/bookings/${bookingId}/guest-review`, guestReviewBody(), token);
}

async function reply(app: Application, reviewId: string, token: string | undefined, text: unknown = REPLY) {
  return send(app, 'POST', `/reviews/${reviewId}/reply`, { text }, token);
}

/** The reviews of a booking as `token` reads them on the booking. */
async function reviewsOf(app: Application, bookingId: string, token: string) {
  const read = await send(app, 'GET', `/bookings/${bookingId}/reviews`, undefined, token);
  expect(read.status).toBe(200);
  return (await read.json()) as { traveller: Review | null; host: Record<string, unknown> | null };
}

async function reviewsOfListing(app: Application, listingId: string, token?: string): Promise<Review[]> {
  const read = await send(app, 'GET', `/listings/${listingId}/reviews`, undefined, token);
  expect(read.status).toBe(200);
  return (await read.json()) as Review[];
}

/**
 * A stay of the host's listing, its traveller's review written on day 5 and the host's review of the guest written too, so the
 * traveller's review is published. Answers the stay's parties and listing, the clock's server, and the review's id.
 */
async function publishedReview(app: Application) {
  const { host, guest, listingId, bookingId } = await oneStay(app);
  const later = await moveClock(app, 5);
  expect((await writeReview(later, bookingId, guest.token)).status).toBe(201);
  expect((await writeGuestReview(later, bookingId, host.token)).status).toBe(201);
  const reviewId = (await reviewsOf(later, bookingId, guest.token)).traveller!.id;
  return { host, guest, listingId, bookingId, later, reviewId };
}

describe('replying to a review', () => {
  it('is written by the host of the reviewed listing, and shows with the review on both reads, to anyone', async () => {
    const app = await startAt(0);
    const { host, guest, listingId, bookingId, later, reviewId } = await publishedReview(app);

    const written = await reply(later, reviewId, host.token);
    expect(written.status).toBe(201);
    expect(Object.keys((await written.json()) as object)).toEqual(['id']);

    const [listed] = await reviewsOfListing(later, listingId);
    expect(listed).toMatchObject({ id: reviewId, comment: COMMENT });
    expect(listed!.reply).toEqual({ text: REPLY, createdAt: expect.any(String) });
    // The time it was written is OpenStay's: the machine's day moved by the offset.
    expect(listed!.reply!.createdAt.slice(0, 10)).toBe(daysFromToday(5));

    expect((await reviewsOf(later, bookingId, guest.token)).traveller!.reply).toEqual(listed!.reply);
    // Anyone who reads the listing, signed in or not, reads the reply too.
    expect((await reviewsOfListing(later, listingId))[0]!.reply).toEqual(listed!.reply);
  });

  it('is written by a manager of the listing’s organisation, and not by a viewer of it', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const { manager, viewer, orgId } = await organisedListing(app, host);
    const listingId = await published(app, host);
    expect(
      (await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId: orgId }, host.token))
        .status,
    ).toBe(200);
    const bookingId = await bookStay(app, guest, listingId, 1, host);
    // Written on day 5 by the traveller, and the window closes on day 19 with no host review: published by then.
    const day5 = await moveClock(app, 5);
    expect((await writeReview(day5, bookingId, guest.token)).status).toBe(201);
    const reviewId = (await reviewsOf(day5, bookingId, guest.token)).traveller!.id;
    const day19 = await moveClock(day5, 19);

    expect((await reply(day19, reviewId, viewer.token)).status).toBe(403);
    expect((await reply(day19, reviewId, manager.token)).status).toBe(201);
    expect((await reviewsOfListing(day19, listingId))[0]!.reply!.text).toBe(REPLY);
  });

  it('is refused while the review is not published, and written once both reviews of the stay are written', async () => {
    const app = await startAt(0);
    const { host, guest, listingId, bookingId } = await oneStay(app);
    const later = await moveClock(app, 5);
    expect((await writeReview(later, bookingId, guest.token)).status).toBe(201);
    const reviewId = (await reviewsOf(later, bookingId, guest.token)).traveller!.id;

    // Only the traveller's review is written, and the window is open: it is not published, so it has no reply yet.
    expect(await reviewsOfListing(later, listingId)).toEqual([]);
    expect((await reply(later, reviewId, host.token)).status).toBe(409);

    expect((await writeGuestReview(later, bookingId, host.token)).status).toBe(201);
    expect((await reply(later, reviewId, host.token)).status).toBe(201);
    expect((await reviewsOfListing(later, listingId))[0]!.reply!.text).toBe(REPLY);
  });

  it('is refused to the traveller of the stay (403), to a stranger (404), and to anyone not signed in (401)', async () => {
    const app = await startAt(0);
    const { host, guest, listingId, later, reviewId } = await publishedReview(app);
    const stranger = await account(later, 'stranger@example.com', ['host']);

    expect((await reply(later, reviewId, guest.token)).status).toBe(403);
    expect((await reply(later, reviewId, stranger.token)).status).toBe(404);
    expect((await reply(later, reviewId, undefined)).status).toBe(401);
    expect((await reviewsOfListing(later, listingId))[0]!.reply).toBeNull();

    // And the host still may: the refusals wrote nothing.
    expect((await reply(later, reviewId, host.token)).status).toBe(201);
  });

  it('is written once: a second reply, by the host or by a manager, is refused, and the first one stands', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const { manager, orgId } = await organisedListing(app, host);
    const listingId = await published(app, host);
    expect(
      (await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId: orgId }, host.token))
        .status,
    ).toBe(200);
    const bookingId = await bookStay(app, guest, listingId, 1, host);
    const later = await moveClock(app, 5);
    expect((await writeReview(later, bookingId, guest.token)).status).toBe(201);
    expect((await writeGuestReview(later, bookingId, host.token)).status).toBe(201);
    const reviewId = (await reviewsOf(later, bookingId, guest.token)).traveller!.id;

    expect((await reply(later, reviewId, host.token)).status).toBe(201);
    expect((await reply(later, reviewId, manager.token, 'A second answer, from the manager.')).status).toBe(409);
    expect((await reply(later, reviewId, host.token, 'A second answer, from the host.')).status).toBe(409);
    expect((await reviewsOfListing(later, listingId))[0]!.reply!.text).toBe(REPLY);
  });

  it('given at the same moment to two servers, is written once: the other is refused', async () => {
    const { later, host, reviewId } = await publishedReview(await startAt(0));
    const other = await startAt(5);
    const answers = await Promise.all([
      reply(later, reviewId, host.token, 'The first of the two replies, to the review.'),
      reply(other, reviewId, host.token, 'The second of the two replies, to the review.'),
    ]);
    expect(answers.map(answer => answer.status).sort()).toEqual([201, 409]);
  });

  it('checks the text: 20 to 2,000 characters, and a text that breaks it is refused with the rule named and nothing written', async () => {
    const app = await startAt(0);
    const { host, listingId, later, reviewId } = await publishedReview(app);
    const refused = [
      ['x'.repeat(19), 422, 'COMMENT_TOO_SHORT'],
      ['x'.repeat(2001), 422, 'COMMENT_TOO_LONG'],
      ['', 422, 'COMMENT_TOO_SHORT'],
    ] as const;
    for (const [text, status, error] of refused) {
      const answer = await reply(later, reviewId, host.token, text);
      expect(answer.status).toBe(status);
      expect(await answer.json()).toEqual({ error });
    }
    // A text that is not a string is a malformed body (400), not a rule.
    expect((await reply(later, reviewId, host.token, 12345)).status).toBe(400);
    // A body without the text at all: sent as it is, since the helper's default would supply one.
    expect((await send(later, 'POST', `/reviews/${reviewId}/reply`, {}, host.token)).status).toBe(400);
    expect((await reviewsOfListing(later, listingId))[0]!.reply).toBeNull();
    // A reply of exactly 20 characters is written: the limit is inclusive.
    expect((await reply(later, reviewId, host.token, 'x'.repeat(20))).status).toBe(201);
  });

  it('accepts a reply of 2,000 characters, the longest', async () => {
    const app = await startAt(0);
    const { host, listingId, later, reviewId } = await publishedReview(app);
    const text = 'y'.repeat(2000);
    expect((await reply(later, reviewId, host.token, text)).status).toBe(201);
    expect((await reviewsOfListing(later, listingId))[0]!.reply!.text).toBe(text);
  });

  it('is refused for a host’s review of a guest, which has no reply, and for an unknown review: 404', async () => {
    const app = await startAt(0);
    const { host, guest, bookingId, later } = await publishedReview(app);
    const guestReviewId = (await reviewsOf(later, bookingId, host.token)).host!.id;

    expect((await reply(later, guestReviewId as string, host.token)).status).toBe(404);
    expect((await reply(later, guestReviewId as string, guest.token)).status).toBe(404);
    expect((await reply(later, 'no-such-review', host.token)).status).toBe(404);
  });

  it('is written to the review of its own stay: on a listing with two reviewed stays, each review reads its own reply', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, host);
    const first = await bookStay(app, guest, listingId, 1, host);
    const second = await bookStay(app, guest, listingId, 6, host);
    // Both stays checked out (on days 4 and 9); on day 10 both windows are open, and each is reviewed by both parties.
    const later = await moveClock(app, 10);
    for (const bookingId of [first, second]) {
      expect((await writeReview(later, bookingId, guest.token)).status).toBe(201);
      expect((await writeGuestReview(later, bookingId, host.token)).status).toBe(201);
    }
    const secondReviewId = (await reviewsOf(later, second, guest.token)).traveller!.id;
    expect((await reply(later, secondReviewId, host.token)).status).toBe(201);

    const listed = await reviewsOfListing(later, listingId);
    expect(listed).toHaveLength(2);
    expect(listed.find(review => review.bookingId === second)!.reply!.text).toBe(REPLY);
    expect(listed.find(review => review.bookingId === first)!.reply).toBeNull();
  });

  it('is shown as null on a review with no reply, and a host’s review of a guest has no reply field', async () => {
    const app = await startAt(0);
    const { host, guest, listingId, bookingId, later } = await publishedReview(app);

    const [listed] = await reviewsOfListing(later, listingId);
    expect(Object.keys(listed!)).toEqual([
      'id',
      'bookingId',
      'authorId',
      'cleanliness',
      'accuracy',
      'communication',
      'comment',
      'createdAt',
      'reply',
    ]);
    expect(listed!.reply).toBeNull();
    expect((await reviewsOf(later, bookingId, guest.token)).traveller!.reply).toBeNull();

    const guestReview = (await reviewsOf(later, bookingId, host.token)).host!;
    expect(Object.keys(guestReview)).toEqual(['id', 'bookingId', 'authorId', 'rating', 'comment', 'createdAt']);
  });
});
