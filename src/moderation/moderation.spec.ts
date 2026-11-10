import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const ADMIN = 'admin@example.com';
const DAY_MS = 86_400_000;
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};
const HOUSE_RULES = { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };
const RATINGS = { cleanliness: 5, accuracy: 4, communication: 3 };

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

/** A server on the database, with administrators `ADMIN` and OpenStay's clock moved `offsetDays` days from the machine's. */
async function startAt(offsetDays: number, adminEmails: string | undefined = ADMIN): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    jobsIntervalSeconds: 60,
    clockOffsetDays: offsetDays,
    adminEmails,
  });
  await app.start(0);
  started.push(app);
  return app;
}

/** Stops the server and starts it again on the same database, with the clock moved to `offsetDays`. */
async function moveClock(app: Application, offsetDays: number) {
  const index = started.indexOf(app);
  started.splice(index, 1);
  await app.stop();
  return startAt(offsetDays);
}

/** Lets the clock's milliseconds move on, so that reports made one after another are told apart by their times. */
const tick = () => new Promise(resolve => setTimeout(resolve, 5));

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
  return { id, email, token: await signIn(app, email) };
}

async function signIn(app: Application, email: string): Promise<string> {
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  return ((await signedIn.json()) as { token: string }).token;
}

const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);
const traveller = (app: Application, email = 'guest@example.com') => account(app, email, ['traveller']);

async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'PUT', `/listings/${id}/house-rules`, HOUSE_RULES, owner.token)).status).toBe(200);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** Books a three-night stay of the listing, checking in tomorrow, and declares it paid by the host. Answers the booking's id. */
async function stay(app: Application, guest: Account, listingId: string, owner: Account): Promise<string> {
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
  expect((await send(app, 'POST', `/bookings/${bookingId}/declare-paid`, undefined, owner.token)).status).toBe(200);
  return bookingId;
}

/**
 * A stay checked out on day 4, whose traveller's review is written on day 5, with the host's review of the guest, so that the
 * traveller's review is published. Answers the parties, the listing and the review's id, on the server of day 5.
 */
async function publishedReview(app: Application) {
  const owner = await host(app);
  const guest = await traveller(app);
  const listingId = await published(app, owner);
  const bookingId = await stay(app, guest, listingId, owner);
  const later = await moveClock(app, 5);
  const written = await send(
    later,
    'POST',
    `/bookings/${bookingId}/review`,
    { ...RATINGS, comment: 'Clean, quiet and exactly as shown.' },
    guest.token,
  );
  expect(written.status).toBe(201);
  const reviewId = ((await written.json()) as { id: string }).id;
  const guestReview = await send(
    later,
    'POST',
    `/bookings/${bookingId}/guest-review`,
    { rating: 4, comment: 'The guest arrived on time and left the flat tidy.' },
    owner.token,
  );
  expect(guestReview.status).toBe(201);
  return { owner, guest, listingId, reviewId, later };
}

/** The reports of the queue as an administrator reads them. */
async function queue(app: Application, token: string) {
  const response = await send(app, 'GET', '/admin/reports', undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Record<string, unknown>[];
}

/** A report of a message, by the host side: the message the traveller sent in `text`. Answers the report's id. */
async function reportMessage(app: Application, owner: Account, guest: Account, listingId: string): Promise<string> {
  const created = await send(app, 'POST', '/conversations', { listingId, text: 'Is the flat quiet?' }, guest.token);
  expect(created.status).toBe(201);
  const conversationId = ((await created.json()) as { id: string }).id;
  const read = await send(app, 'GET', `/conversations/${conversationId}`, undefined, owner.token);
  const { messages } = (await read.json()) as { messages: { id: string; text: string }[] };
  const message = messages.find(found => found.text === 'Is the flat quiet?');
  expect(message).toBeDefined();
  const reported = await send(app, 'POST', `/messages/${message!.id}/report`, { reason: 'abusive' }, owner.token);
  expect(reported.status).toBe(201);
  return ((await reported.json()) as { id: string }).id;
}

async function reportListing(
  app: Application,
  listingId: string,
  reporter: Account,
  body: unknown = { reason: 'scam' },
): Promise<string> {
  const response = await send(app, 'POST', `/listings/${listingId}/report`, body, reporter.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function closeReport(
  app: Application,
  id: string,
  decision: 'dismiss' | 'uphold',
  note: string,
  token: string,
): Promise<Response> {
  return send(app, 'POST', `/admin/reports/${id}/${decision}`, { note }, token);
}

describe('the moderation queue', () => {
  it('is read by administrators only: signed out is 401, any other signed-in account 403', async () => {
    const app = await startAt(0);
    const someone = await traveller(app);
    const reader = await traveller(app, ADMIN);

    expect((await send(app, 'GET', '/admin/reports')).status).toBe(401);
    expect((await send(app, 'GET', '/admin/reports', undefined, someone.token)).status).toBe(403);
    expect((await send(app, 'GET', '/admin/reports/nothing')).status).toBe(401);
    expect((await send(app, 'GET', '/admin/reports/nothing', undefined, someone.token)).status).toBe(403);
    expect((await send(app, 'POST', '/admin/reports/nothing/dismiss', { note: 'x' }, someone.token)).status).toBe(403);
    expect((await send(app, 'POST', '/admin/reports/nothing/uphold', { note: 'x' }, someone.token)).status).toBe(403);
    expect((await send(app, 'GET', '/admin/reports', undefined, reader.token)).status).toBe(200);
  });

  it('is empty when nothing is reported', async () => {
    const app = await startAt(0);
    const admin = await traveller(app, ADMIN);

    expect(await queue(app, admin.token)).toEqual([]);
  });

  it('lists every open report of a message, a review and a listing, oldest first, each as it was made', async () => {
    const { owner, guest, listingId, reviewId, later } = await publishedReview(await startAt(0));
    const admin = await traveller(later, ADMIN);
    const other = await traveller(later, 'other@example.com');

    const messageReport = await reportMessage(later, owner, guest, listingId);
    await tick();
    const reviewReport = await send(
      later,
      'POST',
      `/reviews/${reviewId}/report`,
      { reason: 'It names someone else.' },
      other.token,
    );
    expect(reviewReport.status).toBe(201);
    const reviewReportId = ((await reviewReport.json()) as { id: string }).id;
    await tick();
    const listingReport = await reportListing(later, listingId, other, {
      reason: 'inaccurate',
      details: 'The photos are of another flat.',
    });

    expect(await queue(later, admin.token)).toEqual([
      {
        id: messageReport,
        kind: 'message',
        subjectId: expect.any(String),
        reporterId: owner.id,
        reason: 'abusive',
        details: null,
        createdAt: expect.any(String),
      },
      {
        id: reviewReportId,
        kind: 'review',
        subjectId: reviewId,
        reporterId: other.id,
        reason: 'It names someone else.',
        details: null,
        createdAt: expect.any(String),
      },
      {
        id: listingReport,
        kind: 'listing',
        subjectId: listingId,
        reporterId: other.id,
        reason: 'inaccurate',
        details: 'The photos are of another flat.',
        createdAt: expect.any(String),
      },
    ]);
    const times = (await queue(later, admin.token)).map(report => report.createdAt as string);
    expect([...times].sort()).toEqual(times);
  });

  it('answers the shape of a listing report exactly, without its status or close', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const guest = await traveller(app);
    const admin = await traveller(app, ADMIN);
    const id = await reportListing(app, listingId, guest);

    const [only] = await queue(app, admin.token);

    expect(Object.keys(only!).sort()).toEqual(
      ['createdAt', 'details', 'id', 'kind', 'reason', 'reporterId', 'subjectId'].sort(),
    );
    expect(only!.id).toBe(id);
  });

  it('reads any report, open or closed, with how it was closed', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const guest = await traveller(app);
    const admin = await traveller(app, ADMIN);
    const id = await reportListing(app, listingId, guest);

    const open = await send(app, 'GET', `/admin/reports/${id}`, undefined, admin.token);
    expect(open.status).toBe(200);
    expect(await open.json()).toEqual({
      id,
      kind: 'listing',
      subjectId: listingId,
      reporterId: guest.id,
      reason: 'scam',
      details: null,
      createdAt: expect.any(String),
      status: 'open',
      note: null,
      closedBy: null,
      closedAt: null,
    });

    expect((await closeReport(app, id, 'dismiss', 'Checked: the listing is genuine.', admin.token)).status).toBe(200);

    const closed = await send(app, 'GET', `/admin/reports/${id}`, undefined, admin.token);
    expect(await closed.json()).toEqual({
      id,
      kind: 'listing',
      subjectId: listingId,
      reporterId: guest.id,
      reason: 'scam',
      details: null,
      createdAt: expect.any(String),
      status: 'dismissed',
      note: 'Checked: the listing is genuine.',
      closedBy: admin.id,
      closedAt: expect.any(String),
    });
  });

  it('answers 404 for a report that does not exist, to an administrator', async () => {
    const app = await startAt(0);
    const admin = await traveller(app, ADMIN);

    expect((await send(app, 'GET', '/admin/reports/no-such-report', undefined, admin.token)).status).toBe(404);
    expect((await closeReport(app, 'no-such-report', 'uphold', 'Nothing to see.', admin.token)).status).toBe(404);
  });
});

describe('closing a report', () => {
  it('dismisses a report: it leaves the queue, closed as dismissed with its note, by the administrator', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const guest = await traveller(app);
    const admin = await traveller(app, ADMIN);
    const id = await reportListing(app, listingId, guest);

    const response = await closeReport(app, id, 'dismiss', 'Nothing wrong with it.', admin.token);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      id,
      status: 'dismissed',
      note: 'Nothing wrong with it.',
      closedBy: admin.id,
      closedAt: expect.any(String),
    });
    expect(await queue(app, admin.token)).toEqual([]);
  });

  it('upholds a report, the same way, with its own decision', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const guest = await traveller(app);
    const admin = await traveller(app, ADMIN);
    const id = await reportListing(app, listingId, guest);

    const response = await closeReport(app, id, 'uphold', 'The listing is a scam.', admin.token);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id, status: 'upheld', note: 'The listing is a scam.' });
    expect(await queue(app, admin.token)).toEqual([]);
  });

  it('takes a note of 1 to 500 characters: one outside it is refused (400) and nothing is closed', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const guest = await traveller(app);
    const admin = await traveller(app, ADMIN);
    const id = await reportListing(app, listingId, guest);

    expect((await closeReport(app, id, 'dismiss', '', admin.token)).status).toBe(400);
    expect((await closeReport(app, id, 'uphold', 'x'.repeat(501), admin.token)).status).toBe(400);
    expect((await send(app, 'POST', `/admin/reports/${id}/dismiss`, {}, admin.token)).status).toBe(400);
    expect((await closeReport(app, id, 'uphold', 'x'.repeat(500), admin.token)).status).toBe(200);
  });

  it('refuses a second closing of a closed report (409), whichever decision it is', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const guest = await traveller(app);
    const admin = await traveller(app, ADMIN);
    const id = await reportListing(app, listingId, guest);
    expect((await closeReport(app, id, 'dismiss', 'First.', admin.token)).status).toBe(200);

    expect((await closeReport(app, id, 'dismiss', 'Again.', admin.token)).status).toBe(409);
    expect((await closeReport(app, id, 'uphold', 'Again.', admin.token)).status).toBe(409);

    const read = await send(app, 'GET', `/admin/reports/${id}`, undefined, admin.token);
    expect(await read.json()).toMatchObject({ status: 'dismissed', note: 'First.' });
  });

  it('closes every other open report on the same subject the same way, with the same note', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const admin = await traveller(app, ADMIN);
    const reporters = [await traveller(app, 'a@example.com'), await traveller(app, 'b@example.com')];
    const first = await reportListing(app, listingId, reporters[0]!);
    const second = await reportListing(app, listingId, reporters[1]!);
    const third = await reportListing(app, listingId, await traveller(app, 'c@example.com'));
    expect(await queue(app, admin.token)).toHaveLength(3);

    expect((await closeReport(app, second, 'uphold', 'Upheld for all.', admin.token)).status).toBe(200);

    expect(await queue(app, admin.token)).toEqual([]);
    const read = async (id: string) =>
      (await (await send(app, 'GET', `/admin/reports/${id}`, undefined, admin.token)).json()) as Record<
        string,
        unknown
      >;
    const closed = [await read(first), await read(second), await read(third)];
    for (const report of closed) {
      expect(report).toMatchObject({ status: 'upheld', note: 'Upheld for all.', closedBy: admin.id });
    }
    expect(new Set(closed.map(report => report.closedAt)).size).toBe(1);
  });

  it('leaves the open reports of other subjects open', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const other = await published(app, owner);
    const admin = await traveller(app, ADMIN);
    const id = await reportListing(app, listingId, await traveller(app, 'a@example.com'));
    const elsewhere = await reportListing(app, other, await traveller(app, 'b@example.com'));

    expect((await closeReport(app, id, 'dismiss', 'Closed.', admin.token)).status).toBe(200);

    expect((await queue(app, admin.token)).map(report => report.id)).toEqual([elsewhere]);
  });

  it('a report made after its subject was closed is open again', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const admin = await traveller(app, ADMIN);
    const first = await reportListing(app, listingId, await traveller(app, 'a@example.com'));
    expect((await closeReport(app, first, 'dismiss', 'Closed.', admin.token)).status).toBe(200);

    const later = await reportListing(app, listingId, await traveller(app, 'b@example.com'));

    expect((await queue(app, admin.token)).map(report => report.id)).toEqual([later]);
    expect((await closeReport(app, later, 'dismiss', 'Looked again.', admin.token)).status).toBe(200);
  });

  it('closes a report of a message, as the message subject', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const admin = await traveller(app, ADMIN);
    const id = await reportMessage(app, owner, guest, listingId);

    expect((await closeReport(app, id, 'uphold', 'The message is abusive.', admin.token)).status).toBe(200);

    expect(await queue(app, admin.token)).toEqual([]);
    const read = await send(app, 'GET', `/admin/reports/${id}`, undefined, admin.token);
    expect(await read.json()).toMatchObject({
      kind: 'message',
      status: 'upheld',
      note: 'The message is abusive.',
      closedBy: admin.id,
    });
  });

  it('closes a review report and reads it closed', async () => {
    const { reviewId, later } = await publishedReview(await startAt(0));
    const admin = await traveller(later, ADMIN);
    const reporter = await traveller(later, 'other@example.com');
    const reviewReport = await send(
      later,
      'POST',
      `/reviews/${reviewId}/report`,
      { reason: 'Unfair.' },
      reporter.token,
    );
    const id = ((await reviewReport.json()) as { id: string }).id;

    expect((await closeReport(later, id, 'dismiss', 'The review stands.', admin.token)).status).toBe(200);

    expect(await queue(later, admin.token)).toEqual([]);
    expect(await (await send(later, 'GET', `/admin/reports/${id}`, undefined, admin.token)).json()).toMatchObject({
      kind: 'review',
      status: 'dismissed',
      note: 'The review stands.',
    });
  });

  it('of two administrators closing the same report at the same moment, one is answered and the other refused (409)', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const admin = await traveller(app, ADMIN);
    const id = await reportListing(app, listingId, await traveller(app, 'a@example.com'));
    const second = await startAt(0);
    const adminToken = await signIn(second, ADMIN);

    const [one, two] = await Promise.all([
      closeReport(app, id, 'dismiss', 'From the first server.', admin.token),
      closeReport(second, id, 'uphold', 'From the second server.', adminToken),
    ]);

    expect([one.status, two.status].sort()).toEqual([200, 409]);
    const read = await send(app, 'GET', `/admin/reports/${id}`, undefined, admin.token);
    const report = (await read.json()) as { status: string; note: string };
    const winner = one.status === 200 ? 'From the first server.' : 'From the second server.';
    expect(report.note).toBe(winner);
  });
});

describe('administrators', () => {
  it('are the accounts of ADMIN_EMAILS: with none named, nobody reads the queue, and nothing is a server error', async () => {
    const app = await startAt(0, '');
    const owner = await host(app);
    const listingId = await published(app, owner);
    const guest = await traveller(app);
    const id = await reportListing(app, listingId, guest);
    const someone = await traveller(app, ADMIN);

    expect((await send(app, 'GET', '/admin/reports', undefined, someone.token)).status).toBe(403);
    expect((await closeReport(app, id, 'dismiss', 'Nope.', someone.token)).status).toBe(403);
    expect((await send(app, 'GET', `/admin/reports/${id}`, undefined, guest.token)).status).toBe(403);
  });
});
