import { createApplication, Application } from '../app';
import { openFixture, testDatabase } from '../testing/database';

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
const REASON = 'The review names a person who is not the guest of this stay.';

interface Account {
  id: string;
  email: string;
  token: string;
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

/** Books a three-night stay of the listing, checking in tomorrow, and declares it paid by the host. Answers the booking's id. */
async function stay(app: Application, guest: Account, listingId: string, host: Account): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(1), checkOut: daysFromToday(4), guests: 2 },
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

/**
 * A stay checked out on day 4, its traveller's review written on day 5 and, unless `hostReviews` is false, the host's review of
 * the guest written too, so that the traveller's review is published. Answers the parties, the stay and the server on day 5.
 */
async function reviewedStay(app: Application, { hostReviews = true } = {}) {
  const host = await account(app, 'host@example.com', ['host']);
  const guest = await account(app, 'traveller@example.com', ['traveller']);
  const listingId = await published(app, host);
  const bookingId = await stay(app, guest, listingId, host);
  const later = await moveClock(app, 5);
  expect(
    (await send(later, 'POST', `/bookings/${bookingId}/review`, { ...RATINGS, comment: COMMENT }, guest.token)).status,
  ).toBe(201);
  if (hostReviews) {
    expect(
      (
        await send(
          later,
          'POST',
          `/bookings/${bookingId}/guest-review`,
          { rating: 4, comment: GUEST_COMMENT },
          host.token,
        )
      ).status,
    ).toBe(201);
  }
  return { host, guest, listingId, bookingId, later };
}

/** The reviews of a booking as `token` reads them on the booking: the traveller's and the host's, each with its id. */
async function reviewIds(app: Application, bookingId: string, token: string) {
  const read = await send(app, 'GET', `/bookings/${bookingId}/reviews`, undefined, token);
  expect(read.status).toBe(200);
  const body = (await read.json()) as { traveller: { id: string } | null; host: { id: string } | null };
  return { traveller: body.traveller?.id, host: body.host?.id };
}

async function reportOf(app: Application, reviewId: string, token: string | undefined, reason: unknown = REASON) {
  return send(app, 'POST', `/reviews/${reviewId}/report`, { reason }, token);
}

describe('reporting a published review', () => {
  it('is written by any signed-in account but the author, and answers its id', async () => {
    const app = await startAt(0);
    const { host, guest, listingId, bookingId, later } = await reviewedStay(app);
    const { traveller } = await reviewIds(later, bookingId, guest.token);
    const stranger = await account(later, 'stranger@example.com', ['traveller']);

    const written = await reportOf(later, traveller!, stranger.token);
    expect(written.status).toBe(201);
    expect(Object.keys((await written.json()) as object)).toEqual(['id']);
    // The host reports the guest's own review of the traveller's review too: any account but the author.
    expect(
      (await reportOf(later, traveller!, host.token, 'The reviewed stay did not take place as booked.')).status,
    ).toBe(201);

    // The report changes nothing about the review: it is read as before, by everyone, from the listing.
    const listed = await send(later, 'GET', `/listings/${listingId}/reviews`);
    expect(((await listed.json()) as { id: string; comment: string }[]).map(r => [r.id, r.comment])).toEqual([
      [traveller, COMMENT],
    ]);
  });

  it('is kept as a report of kind review, with its reason as written, for the administrators', async () => {
    const app = await startAt(0);
    const { guest, bookingId, later } = await reviewedStay(app);
    const { traveller } = await reviewIds(later, bookingId, guest.token);
    const stranger = await account(later, 'stranger@example.com', ['traveller']);
    const id = ((await (await reportOf(later, traveller!, stranger.token, `  ${REASON}  `)).json()) as { id: string })
      .id;

    const database = await openFixture(databaseUrl);
    const rows = await database
      .prepare('SELECT id, kind, target_id, reporter_id, reason, closed_at FROM reports')
      .all();
    expect(rows).toEqual([
      {
        id,
        kind: 'review',
        target_id: traveller,
        reporter_id: stranger.id,
        reason: `  ${REASON}  `,
        closed_at: null,
      },
    ]);
  });

  it('is written for a host’s review of a guest too, by the traveller; the host reports nothing of its own review', async () => {
    const app = await startAt(0);
    const { guest, bookingId, later, host } = await reviewedStay(app);
    const { host: guestReview } = await reviewIds(later, bookingId, host.token);
    // The traveller reads the host's review of it, and reports it.
    expect((await reportOf(later, guestReview!, guest.token)).status).toBe(201);
    // The host reports the guest review it wrote itself: the author reports nothing of its own review.
    expect((await reportOf(later, guestReview!, host.token)).status).toBe(403);
  });

  it('is refused for the author’s own review, whatever the review’s publication: 403', async () => {
    const app = await startAt(0);
    const { guest, bookingId, later } = await reviewedStay(app);
    const { traveller } = await reviewIds(later, bookingId, guest.token);
    expect((await reportOf(later, traveller!, guest.token)).status).toBe(403);
  });

  it('is refused once per account: a second report of the same review by the same account is 409, another account may report it', async () => {
    const app = await startAt(0);
    const { guest, bookingId, later } = await reviewedStay(app);
    const { traveller } = await reviewIds(later, bookingId, guest.token);
    const first = await account(later, 'first@example.com', ['traveller']);
    const second = await account(later, 'second@example.com', ['traveller']);
    expect((await reportOf(later, traveller!, first.token)).status).toBe(201);
    expect((await reportOf(later, traveller!, first.token, 'Another reason, of the same account.')).status).toBe(409);
    expect((await reportOf(later, traveller!, second.token)).status).toBe(201);
  });

  it('is a 404 for a review that is not published yet, to anyone but its author, who is refused (403) too', async () => {
    const app = await startAt(0);
    const { guest, bookingId, later } = await reviewedStay(app, { hostReviews: false });
    const { traveller } = await reviewIds(later, bookingId, guest.token);
    const stranger = await account(later, 'stranger@example.com', ['traveller']);
    expect((await reportOf(later, traveller!, stranger.token)).status).toBe(404);
    expect((await reportOf(later, traveller!, guest.token)).status).toBe(403);
    // Nothing is stored for the refused reports, so the stranger may report once it is published.
    const afterWindow = await moveClock(later, 19);
    expect((await reportOf(afterWindow, traveller!, stranger.token)).status).toBe(201);
  });

  it('is a 404 for a review that does not exist, and a 401 without a signed-in account', async () => {
    const app = await startAt(0);
    const { guest, bookingId, later } = await reviewedStay(app);
    const { traveller } = await reviewIds(later, bookingId, guest.token);
    const stranger = await account(later, 'stranger@example.com', ['traveller']);
    expect((await reportOf(later, 'no-such-review', stranger.token)).status).toBe(404);
    expect((await reportOf(later, traveller!, undefined)).status).toBe(401);
  });

  it('takes a reason of 1 to 500 characters, and refuses a reason outside it (400) with nothing kept', async () => {
    const app = await startAt(0);
    const { guest, bookingId, later } = await reviewedStay(app);
    const { traveller } = await reviewIds(later, bookingId, guest.token);
    const stranger = await account(later, 'stranger@example.com', ['traveller']);
    expect((await reportOf(later, traveller!, stranger.token, '')).status).toBe(400);
    expect((await reportOf(later, traveller!, stranger.token, 'x'.repeat(501))).status).toBe(400);
    expect((await send(later, 'POST', `/reviews/${traveller}/report`, {}, stranger.token)).status).toBe(400);
    expect((await reportOf(later, traveller!, stranger.token, 'x'.repeat(500))).status).toBe(201);
  });
});
