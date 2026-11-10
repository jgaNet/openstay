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

/** Books a three-night stay of the listing, checking in `checkInDays` days after today, paid by the host. Answers the booking's id. */
async function bookStay(app: Application, guest: Account, listingId: string, checkInDays: number, host: Account) {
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

/** A host with a published listing, and a traveller with one three-night stay of it, checking in tomorrow. */
async function oneStay(app: Application) {
  const host = await account(app, 'host@example.com', ['host']);
  const guest = await account(app, 'traveller@example.com', ['traveller']);
  const listingId = await published(app, host);
  const bookingId = await bookStay(app, guest, listingId, 1, host);
  return { host, guest, listingId, bookingId };
}

/** The body of a traveller's review, with its comment as given. */
function reviewBody(comment: unknown) {
  return { ...RATINGS, comment };
}

/** The reviews of a booking as `token` reads them on the booking. */
async function reviewsOf(app: Application, bookingId: string, token: string) {
  const read = await send(app, 'GET', `/bookings/${bookingId}/reviews`, undefined, token);
  expect(read.status).toBe(200);
  return (await read.json()) as { traveller: { id: string } | null; host: { id: string } | null };
}

/**
 * The stay of the host's listing, its traveller's review written on day 5 and the host's review of the guest written too, so
 * the traveller's review is published. Answers the parties, the stay, and the review's id on the server, which is the moved one.
 */
async function publishedReview(app: Application) {
  const { host, guest, listingId, bookingId } = await oneStay(app);
  const later = await moveClock(app, 5);
  expect((await send(later, 'POST', `/bookings/${bookingId}/review`, reviewBody(COMMENT), guest.token)).status).toBe(
    201,
  );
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
  const reviewId = (await reviewsOf(later, bookingId, guest.token)).traveller!.id;
  return { host, guest, listingId, bookingId, later, reviewId };
}

/** The comments a rule refuses, each with the rule the refusal names, in the order the rules are checked. */
const BROKEN_COMMENTS: [string, string][] = [
  ['x'.repeat(19), 'COMMENT_TOO_SHORT'],
  ['', 'COMMENT_TOO_SHORT'],
  ['x'.repeat(2001), 'COMMENT_TOO_LONG'],
  ['Write to anna.b@mail.example.com for the keys, thanks!', 'CONTACT_DETAILS'],
  ['Call +33 6 12 34 56 78 when you arrive at the flat.', 'CONTACT_DETAILS'],
  ['See https://example.com for the photos of the flat now.', 'LINK'],
  ['Photos at WWW.example.com, the flat is as shown online.', 'LINK'],
  // Several broken: the first in the order of the rules names the refusal.
  ['www.example.com', 'COMMENT_TOO_SHORT'],
  [`${'x'.repeat(2000)} www.example.com`, 'COMMENT_TOO_LONG'],
  ['Call 0612345678 or see www.example.com for more details.', 'CONTACT_DETAILS'],
];

describe('the published review rules', () => {
  it('are read by anyone, signed in or not, at GET /review-rules', async () => {
    const app = await startAt(0);
    const signedOut = await send(app, 'GET', '/review-rules');
    expect(signedOut.status).toBe(200);
    expect(await signedOut.json()).toEqual({
      minLength: 20,
      maxLength: 2000,
      forbidden: ['contact-details', 'links'],
    });
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const signedIn = await send(app, 'GET', '/review-rules', undefined, guest.token);
    expect(await signedIn.json()).toEqual({ minLength: 20, maxLength: 2000, forbidden: ['contact-details', 'links'] });
  });

  it('refuse a traveller’s review at once, naming the rule, and write nothing, so the traveller may try again', async () => {
    const app = await startAt(0);
    const { guest, bookingId } = await oneStay(app);
    const later = await moveClock(app, 5);
    for (const [comment, rule] of BROKEN_COMMENTS) {
      const refused = await send(later, 'POST', `/bookings/${bookingId}/review`, reviewBody(comment), guest.token);
      expect(refused.status).toBe(422);
      expect(await refused.json()).toEqual({ error: rule });
    }
    expect((await reviewsOf(later, bookingId, guest.token)).traveller).toBeNull();
    // Nothing was written, so the review is still the traveller's one to write.
    const written = await send(later, 'POST', `/bookings/${bookingId}/review`, reviewBody(COMMENT), guest.token);
    expect(written.status).toBe(201);
    expect((await reviewsOf(later, bookingId, guest.token)).traveller).not.toBeNull();
  });

  it('refuse a host’s review of a guest the same way, and write nothing', async () => {
    const app = await startAt(0);
    const { host, guest, bookingId } = await oneStay(app);
    const later = await moveClock(app, 5);
    for (const [comment, rule] of BROKEN_COMMENTS) {
      const refused = await send(
        later,
        'POST',
        `/bookings/${bookingId}/guest-review`,
        { rating: 4, comment },
        host.token,
      );
      expect(refused.status).toBe(422);
      expect(await refused.json()).toEqual({ error: rule });
    }
    expect((await reviewsOf(later, bookingId, host.token)).host).toBeNull();
    const written = await send(
      later,
      'POST',
      `/bookings/${bookingId}/guest-review`,
      { rating: 4, comment: GUEST_COMMENT },
      host.token,
    );
    expect(written.status).toBe(201);
    // The traveller's review is still written, and the guest's is published with it.
    expect((await send(later, 'POST', `/bookings/${bookingId}/review`, reviewBody(COMMENT), guest.token)).status).toBe(
      201,
    );
  });

  it('refuse a host’s reply the same way, and write nothing', async () => {
    const app = await startAt(0);
    const { host, listingId, later, reviewId } = await publishedReview(app);
    for (const [text, rule] of BROKEN_COMMENTS) {
      const refused = await send(later, 'POST', `/reviews/${reviewId}/reply`, { text }, host.token);
      expect(refused.status).toBe(422);
      expect(await refused.json()).toEqual({ error: rule });
    }
    const listed = await send(later, 'GET', `/listings/${listingId}/reviews`);
    expect(((await listed.json()) as { reply: unknown }[])[0]!.reply).toBeNull();
    expect((await send(later, 'POST', `/reviews/${reviewId}/reply`, { text: REPLY }, host.token)).status).toBe(201);
  });

  it('are checked after who may write, and before the state of the stay: a refusal of the rules comes first', async () => {
    const app = await startAt(0);
    const { host, guest, bookingId } = await oneStay(app);
    // Before check-out, the stay is not reviewable (409); a broken comment is still named at once (422), and a stranger is 403.
    expect((await send(app, 'POST', `/bookings/${bookingId}/review`, reviewBody(COMMENT), guest.token)).status).toBe(
      409,
    );
    expect(
      (await send(app, 'POST', `/bookings/${bookingId}/review`, reviewBody('x'.repeat(5)), guest.token)).status,
    ).toBe(422);
    expect(
      (await send(app, 'POST', `/bookings/${bookingId}/guest-review`, { rating: 4, comment: 'www.x.org' }, host.token))
        .status,
    ).toBe(422);
    const stranger = await account(app, 'stranger@example.com', ['traveller']);
    expect(
      (await send(app, 'POST', `/bookings/${bookingId}/review`, reviewBody('x'.repeat(5)), stranger.token)).status,
    ).toBe(404);
    expect(
      (await send(app, 'POST', `/bookings/${bookingId}/review`, reviewBody('x'.repeat(5)), host.token)).status,
    ).toBe(403);
  });

  it('still refuse a missing or non-string text as a malformed body (400), not as a rule', async () => {
    const app = await startAt(0);
    const { guest, bookingId } = await oneStay(app);
    const later = await moveClock(app, 5);
    expect((await send(later, 'POST', `/bookings/${bookingId}/review`, { ...RATINGS }, guest.token)).status).toBe(400);
    expect((await send(later, 'POST', `/bookings/${bookingId}/review`, reviewBody(12345), guest.token)).status).toBe(
      400,
    );
  });

  it('takes a comment of exactly 2,000 characters, the longest', async () => {
    const app = await startAt(0);
    const { guest, bookingId } = await oneStay(app);
    const later = await moveClock(app, 5);
    expect(
      (await send(later, 'POST', `/bookings/${bookingId}/review`, reviewBody('x'.repeat(2000)), guest.token)).status,
    ).toBe(201);
  });
});
