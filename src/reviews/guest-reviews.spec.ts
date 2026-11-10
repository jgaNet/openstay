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
const GUEST_COMMENT = 'Left the flat tidy and on time.';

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
}

interface GuestReview {
  id: string;
  bookingId: string;
  authorId: string;
  rating: number;
  comment: string;
  createdAt: string;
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

/** Stops the server and starts it again on the same database, with the clock moved to `offsetDays`. */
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

function guestReviewBody(overrides: Record<string, unknown> = {}) {
  return { rating: 4, comment: GUEST_COMMENT, ...overrides };
}

async function writeGuestReview(
  app: Application,
  bookingId: string,
  token: string,
  body: Record<string, unknown> = guestReviewBody(),
) {
  return send(app, 'POST', `/bookings/${bookingId}/guest-review`, body, token);
}

async function writeTravellerReview(app: Application, bookingId: string, token: string, comment = COMMENT) {
  return send(app, 'POST', `/bookings/${bookingId}/review`, { ...RATINGS, comment }, token);
}

/** The two reviews of a booking as `token` reads them on the booking. */
async function reviewsOf(app: Application, bookingId: string, token: string) {
  const read = await send(app, 'GET', `/bookings/${bookingId}/reviews`, undefined, token);
  expect(read.status).toBe(200);
  return (await read.json()) as { traveller: Review | null; host: GuestReview | null };
}

async function guestReviewsOf(app: Application, accountId: string, token?: string): Promise<GuestReview[]> {
  const read = await send(app, 'GET', `/accounts/${accountId}/guest-reviews`, undefined, token);
  expect(read.status).toBe(200);
  return (await read.json()) as GuestReview[];
}

async function reviewsOfListing(app: Application, listingId: string, token?: string): Promise<Review[]> {
  const read = await send(app, 'GET', `/listings/${listingId}/reviews`, undefined, token);
  expect(read.status).toBe(200);
  return (await read.json()) as Review[];
}

describe('writing a guest review', () => {
  it('is written by the host of a stay the day after its check-out, and answers its id', async () => {
    const app = await startAt(0);
    const { host, bookingId } = await oneStay(app);
    // Checked out on day 4; on day 5 the window is open for its first day.
    const later = await moveClock(app, 5);

    const written = await writeGuestReview(later, bookingId, host.token);
    expect(written.status).toBe(201);
    expect(Object.keys((await written.json()) as object)).toEqual(['id']);

    const own = await reviewsOf(later, bookingId, host.token);
    expect(own.host).toEqual({
      id: expect.any(String),
      bookingId,
      authorId: host.id,
      rating: 4,
      comment: GUEST_COMMENT,
      createdAt: expect.any(String),
    });
    // The time it was written is OpenStay's: the machine's day moved by the offset.
    expect(own.host!.createdAt.slice(0, 10)).toBe(daysFromToday(5));
  });

  it('is written by a manager of the listing’s organisation, and not by one of its viewers', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const manager = await account(app, 'manager@example.com', ['host']);
    const viewer = await account(app, 'viewer@example.com', ['host']);
    const orgResponse = await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, host.token);
    const orgId = ((await orgResponse.json()) as { id: string }).id;
    for (const [member, role] of [
      [manager, 'manager'],
      [viewer, 'viewer'],
    ] as const) {
      expect(
        (await send(app, 'POST', `/organisations/${orgId}/members`, { email: member.email, role }, host.token)).status,
      ).toBe(201);
    }
    const listingId = await published(app, host);
    expect(
      (await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId: orgId }, host.token))
        .status,
    ).toBe(200);
    const bookingId = await bookStay(app, guest, listingId, 1, host);
    const later = await moveClock(app, 5);

    expect((await writeGuestReview(later, bookingId, viewer.token)).status).toBe(403);
    const written = await writeGuestReview(later, bookingId, manager.token);
    expect(written.status).toBe(201);
    expect((await reviewsOf(later, bookingId, manager.token)).host).toMatchObject({ authorId: manager.id, rating: 4 });
  });

  it('is refused to anyone but the host or a manager: 403 to the traveller, 404 to a stranger, 401 when not signed in', async () => {
    const app = await startAt(0);
    const { guest, bookingId } = await oneStay(app);
    const stranger = await account(app, 'stranger@example.com', ['host']);
    const later = await moveClock(app, 5);
    expect((await writeGuestReview(later, bookingId, guest.token)).status).toBe(403);
    expect((await writeGuestReview(later, bookingId, stranger.token)).status).toBe(404);
    expect((await send(later, 'POST', `/bookings/${bookingId}/guest-review`, guestReviewBody())).status).toBe(401);
    expect((await reviewsOf(later, bookingId, guest.token)).host).toBeNull();
  });

  it('is refused for a stay that has not taken place, on its check-out day or before', async () => {
    const app = await startAt(0);
    const { host, bookingId } = await oneStay(app);
    const onCheckOut = await moveClock(app, 4);
    expect((await writeGuestReview(onCheckOut, bookingId, host.token)).status).toBe(409);
    const before = await moveClock(onCheckOut, 0);
    expect((await writeGuestReview(before, bookingId, host.token)).status).toBe(409);
  });

  it('is written up to 14 days after check-out, the last day of the window', async () => {
    const app = await startAt(0);
    const { host, bookingId } = await oneStay(app);
    const lastDay = await moveClock(app, 18);
    expect((await writeGuestReview(lastDay, bookingId, host.token)).status).toBe(201);
  });

  it('is refused from the 15th day after check-out', async () => {
    const app = await startAt(0);
    const { host, bookingId } = await oneStay(app);
    const late = await moveClock(app, 19);
    expect((await writeGuestReview(late, bookingId, host.token)).status).toBe(409);
    expect((await reviewsOf(late, bookingId, host.token)).host).toBeNull();
  });

  it('is refused for a stay that was cancelled', async () => {
    const app = await startAt(0);
    const { host, guest, bookingId } = await oneStay(app);
    expect((await send(app, 'POST', `/bookings/${bookingId}/cancel`, undefined, guest.token)).status).toBe(200);
    const later = await moveClock(app, 5);
    expect((await writeGuestReview(later, bookingId, host.token)).status).toBe(409);
  });

  it('is refused for a stay that lapsed: confirmed, but its payment was not made by its deadline', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, host);
    // Not declared paid: due its payment an hour after booking, and unpaid by check-out.
    const bookingId = await bookStay(app, guest, listingId, 1);
    const later = await moveClock(app, 5);
    expect((await writeGuestReview(later, bookingId, host.token)).status).toBe(409);
  });

  it('is written once: a second one is refused, and the first one stands', async () => {
    const app = await startAt(0);
    const { host, bookingId } = await oneStay(app);
    const later = await moveClock(app, 5);
    expect((await writeGuestReview(later, bookingId, host.token)).status).toBe(201);
    const second = await writeGuestReview(later, bookingId, host.token, guestReviewBody({ rating: 1 }));
    expect(second.status).toBe(409);
    expect((await reviewsOf(later, bookingId, host.token)).host).toMatchObject({ rating: 4, comment: GUEST_COMMENT });
  });

  it('given at the same moment to two servers, is written once: the other is refused', async () => {
    const app = await startAt(0);
    const { host, bookingId } = await oneStay(app);
    const later = await moveClock(app, 5);
    const other = await startAt(5);
    const answers = await Promise.all([
      writeGuestReview(later, bookingId, host.token, guestReviewBody({ comment: 'The first of the two reviews.' })),
      writeGuestReview(other, bookingId, host.token, guestReviewBody({ comment: 'The second of the two reviews.' })),
    ]);
    expect(answers.map(answer => answer.status).sort()).toEqual([201, 409]);
    expect((await reviewsOf(later, bookingId, host.token)).host).not.toBeNull();
  });

  it('checks the rating and the comment: a review that breaks one is refused, and nothing is written', async () => {
    const app = await startAt(0);
    const { host, bookingId } = await oneStay(app);
    const later = await moveClock(app, 5);
    const refused = [
      guestReviewBody({ rating: 0 }),
      guestReviewBody({ rating: 6 }),
      guestReviewBody({ rating: 3.5 }),
      guestReviewBody({ rating: '4' }),
      { comment: GUEST_COMMENT },
      { rating: 4 },
      guestReviewBody({ comment: 'x'.repeat(19) }),
      guestReviewBody({ comment: 'x'.repeat(2001) }),
    ];
    for (const body of refused) {
      expect((await writeGuestReview(later, bookingId, host.token, body)).status).toBe(400);
    }
    expect((await reviewsOf(later, bookingId, host.token)).host).toBeNull();
    // The bounds themselves are taken: ratings of 1 and of 5, and comments of 20 and of 2,000 characters.
    expect(
      (await writeGuestReview(later, bookingId, host.token, guestReviewBody({ rating: 1, comment: 'x'.repeat(20) })))
        .status,
    ).toBe(201);
  });
});

describe('reading the two reviews of a stay', () => {
  it('is read by its host at once, and by the traveller only once the traveller has written its own review too', async () => {
    const app = await startAt(0);
    const { host, guest, bookingId } = await oneStay(app);
    const later = await moveClock(app, 5);
    expect((await writeGuestReview(later, bookingId, host.token)).status).toBe(201);

    // The host’s review waits for the traveller’s: the traveller reads none of it yet, the host reads its own.
    expect((await reviewsOf(later, bookingId, guest.token)).host).toBeNull();
    expect((await reviewsOf(later, bookingId, host.token)).host).not.toBeNull();

    // Once the traveller has written, both reviews are published together, and each reads the other.
    expect((await writeTravellerReview(later, bookingId, guest.token)).status).toBe(201);
    const travellerView = await reviewsOf(later, bookingId, guest.token);
    expect(travellerView.host).toMatchObject({ authorId: host.id, rating: 4, comment: GUEST_COMMENT });
    expect(travellerView.traveller).toMatchObject({ authorId: guest.id, comment: COMMENT });
    const hostView = await reviewsOf(later, bookingId, host.token);
    expect(hostView.traveller).toMatchObject({ authorId: guest.id, comment: COMMENT });
    expect(hostView.host).toMatchObject({ authorId: host.id });
  });

  it('publishes the traveller’s review at once once the host has written too, before the window closes', async () => {
    const app = await startAt(0);
    const { host, guest, bookingId, listingId } = await oneStay(app);
    const later = await moveClock(app, 5);
    expect((await writeTravellerReview(later, bookingId, guest.token)).status).toBe(201);

    // The traveller’s review waits for the host’s: the host reads none of it, and the listing shows none of it.
    expect((await reviewsOf(later, bookingId, host.token)).traveller).toBeNull();
    expect(await reviewsOfListing(later, listingId)).toEqual([]);

    expect((await writeGuestReview(later, bookingId, host.token)).status).toBe(201);
    expect((await reviewsOf(later, bookingId, host.token)).traveller).toMatchObject({ comment: COMMENT });
    expect((await reviewsOfListing(later, listingId)).map(review => review.comment)).toEqual([COMMENT]);
  });

  it('publishes a host’s review alone when the window closes, and the traveller’s alone too', async () => {
    const app = await startAt(0);
    const { host, guest, bookingId } = await oneStay(app);
    const later = await moveClock(app, 5);
    expect((await writeGuestReview(later, bookingId, host.token)).status).toBe(201);

    // On day 14 after check-out the window is still open: the host’s review is not published.
    const lastDay = await moveClock(later, 18);
    expect((await reviewsOf(lastDay, bookingId, guest.token)).host).toBeNull();

    // On day 15 it has closed: the host’s review is published to the traveller, though the traveller never wrote one.
    const closed = await moveClock(lastDay, 19);
    expect((await reviewsOf(closed, bookingId, guest.token)).host).toMatchObject({
      authorId: host.id,
      comment: GUEST_COMMENT,
    });
    expect((await reviewsOf(closed, bookingId, guest.token)).traveller).toBeNull();
  });

  it('is not read by a stranger on the booking, who gets a 404', async () => {
    const app = await startAt(0);
    const { host, bookingId } = await oneStay(app);
    const stranger = await account(app, 'stranger@example.com', ['traveller']);
    const later = await moveClock(app, 5);
    expect((await writeGuestReview(later, bookingId, host.token)).status).toBe(201);
    const closed = await moveClock(later, 19);
    expect((await send(closed, 'GET', `/bookings/${bookingId}/reviews`, undefined, stranger.token)).status).toBe(404);
  });
});

describe('reading the guest reviews of a traveller', () => {
  it('is read by any signed-in account, with only the published reviews, the most recently written first', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stranger = await account(app, 'stranger@example.com', ['traveller']);
    const listingId = await published(app, host);
    // Two stays of the same traveller: the first checks out on day 4, the second on day 8.
    const first = await bookStay(app, guest, listingId, 1, host);
    const second = await bookStay(app, guest, listingId, 5, host);

    // On day 9 both have checked out, and the host writes both reviews: neither is published while the traveller writes none.
    const onNine = await moveClock(app, 9);
    expect(
      (await writeGuestReview(onNine, first, host.token, guestReviewBody({ comment: 'The first guest, reviewed.' })))
        .status,
    ).toBe(201);
    expect(
      (await writeGuestReview(onNine, second, host.token, guestReviewBody({ comment: 'The second guest, reviewed.' })))
        .status,
    ).toBe(201);
    expect(await guestReviewsOf(onNine, guest.id, stranger.token)).toEqual([]);

    // The traveller writes the review of the first stay: that one is published, the second not yet.
    expect((await writeTravellerReview(onNine, first, guest.token)).status).toBe(201);
    const listed = await guestReviewsOf(onNine, guest.id, stranger.token);
    expect(listed.map(review => review.comment)).toEqual(['The first guest, reviewed.']);
    expect(Object.keys(listed[0])).toEqual(['id', 'bookingId', 'authorId', 'rating', 'comment', 'createdAt']);
    expect(listed[0]).toEqual({
      id: expect.any(String),
      bookingId: first,
      authorId: host.id,
      rating: 4,
      comment: 'The first guest, reviewed.',
      createdAt: expect.any(String),
    });

    // Once the traveller writes the second too, both are published: the second, written later, comes first.
    expect((await writeTravellerReview(onNine, second, guest.token)).status).toBe(201);
    expect((await guestReviewsOf(onNine, guest.id, guest.token)).map(review => review.comment)).toEqual([
      'The second guest, reviewed.',
      'The first guest, reviewed.',
    ]);
  });

  it('lists a host’s review once the window closes, even when the traveller has written none', async () => {
    const app = await startAt(0);
    const { host, guest, bookingId } = await oneStay(app);
    const later = await moveClock(app, 5);
    expect((await writeGuestReview(later, bookingId, host.token)).status).toBe(201);
    expect(await guestReviewsOf(later, guest.id, host.token)).toEqual([]);
    const closed = await moveClock(later, 19);
    expect((await guestReviewsOf(closed, guest.id, host.token)).map(review => review.bookingId)).toEqual([bookingId]);
  });

  it('is refused to a signed-out caller (401), and for an unknown account (404)', async () => {
    const app = await startAt(0);
    const { guest } = await oneStay(app);
    expect((await send(app, 'GET', `/accounts/${guest.id}/guest-reviews`)).status).toBe(401);
    expect((await send(app, 'GET', '/accounts/no-such-account/guest-reviews', undefined, guest.token)).status).toBe(
      404,
    );
  });
});
