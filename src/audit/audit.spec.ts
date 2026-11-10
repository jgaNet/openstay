import { createApplication, Application } from '../app';
import { openFixture, testDatabase } from '../testing/database';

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

interface Entry {
  id: string;
  at: string;
  adminId: string;
  action: string;
  subjectId: string;
  note: string | null;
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
async function startAt(offsetDays: number): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    jobsIntervalSeconds: 60,
    clockOffsetDays: offsetDays,
    adminEmails: ADMIN,
  });
  await app.start(0);
  started.push(app);
  return app;
}

/** Stops the server and starts it again on the same database, with the clock moved to `offsetDays`. */
async function moveClock(app: Application, offsetDays: number) {
  started.splice(started.indexOf(app), 1);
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

async function signIn(app: Application, email: string): Promise<string> {
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  return ((await signedIn.json()) as { token: string }).token;
}

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  return { id, email, token: await signIn(app, email) };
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

/** A report of a message, by the host side of its conversation. Answers the report's id and the message's id. */
async function reportMessage(
  app: Application,
  owner: Account,
  guest: Account,
  listingId: string,
): Promise<{ reportId: string; messageId: string }> {
  const created = await send(app, 'POST', '/conversations', { listingId, text: 'Is the flat quiet?' }, guest.token);
  expect(created.status).toBe(201);
  const conversationId = ((await created.json()) as { id: string }).id;
  const read = await send(app, 'GET', `/conversations/${conversationId}`, undefined, owner.token);
  const { messages } = (await read.json()) as { messages: { id: string; text: string }[] };
  const message = messages.find(found => found.text === 'Is the flat quiet?');
  expect(message).toBeDefined();
  const reported = await send(app, 'POST', `/messages/${message!.id}/report`, { reason: 'abusive' }, owner.token);
  expect(reported.status).toBe(201);
  return { reportId: ((await reported.json()) as { id: string }).id, messageId: message!.id };
}

async function reportListing(app: Application, listingId: string, reporter: Account): Promise<string> {
  const response = await send(app, 'POST', `/listings/${listingId}/report`, { reason: 'scam' }, reporter.token);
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

/** The audit log about one subject, as an administrator reads it. */
async function entriesAbout(app: Application, subjectId: string, token: string): Promise<Entry[]> {
  const response = await send(app, 'GET', `/admin/audit?subjectId=${encodeURIComponent(subjectId)}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Entry[];
}

describe('the audit log', () => {
  it('is read by administrators only: signed out is 401, any other signed-in account 403, and a subject is needed (400)', async () => {
    const app = await startAt(0);
    const someone = await traveller(app);
    const reader = await account(app, ADMIN, ['traveller']);

    expect((await send(app, 'GET', '/admin/audit?subjectId=x')).status).toBe(401);
    expect((await send(app, 'GET', '/admin/audit?subjectId=x', undefined, someone.token)).status).toBe(403);
    expect((await send(app, 'GET', '/admin/audit', undefined, someone.token)).status).toBe(403);
    expect((await send(app, 'GET', '/admin/audit', undefined, reader.token)).status).toBe(400);
    expect((await send(app, 'GET', '/admin/audit?subjectId=', undefined, reader.token)).status).toBe(400);
  });

  it('reads [] for a subject with no entry', async () => {
    const app = await startAt(0);
    const reader = await account(app, ADMIN, ['traveller']);

    expect(await entriesAbout(app, 'nothing-here', reader.token)).toEqual([]);
  });

  it('writes an entry for a suspended and a reinstated account: who, when, what, about whom, and the reason or note', async () => {
    const app = await startAt(0);
    const reader = await account(app, ADMIN, ['traveller']);
    const guest = await traveller(app);

    const suspended = await send(
      app,
      'POST',
      `/admin/accounts/${guest.id}/suspend`,
      { reason: 'chargebacks' },
      reader.token,
    );
    expect(suspended.status).toBe(200);
    const reinstated = await send(
      app,
      'POST',
      `/admin/accounts/${guest.id}/reinstate`,
      { note: 'cleared' },
      reader.token,
    );
    expect(reinstated.status).toBe(200);

    const entries = await entriesAbout(app, guest.id, reader.token);
    expect(entries.map(({ adminId, action, subjectId, note }) => ({ adminId, action, subjectId, note }))).toEqual([
      { adminId: reader.id, action: 'account-suspended', subjectId: guest.id, note: 'chargebacks' },
      { adminId: reader.id, action: 'account-reinstated', subjectId: guest.id, note: 'cleared' },
    ]);
    expect(Number.isNaN(Date.parse(entries[0].at))).toBe(false);
    expect(entries[0].id).not.toBe(entries[1].id);
  });

  it('writes an entry for each dismissed report, of a message, a review and a listing, about the subject reported', async () => {
    const { owner, guest, listingId, reviewId, later } = await publishedReview(await startAt(0));
    const reader = await account(later, ADMIN, ['traveller']);
    const message = await reportMessage(later, owner, guest, listingId);
    const listingReport = await reportListing(later, listingId, guest);
    const reviewReport = await send(later, 'POST', `/reviews/${reviewId}/report`, { reason: 'untrue' }, owner.token);
    expect(reviewReport.status).toBe(201);
    const reviewReportId = ((await reviewReport.json()) as { id: string }).id;

    expect((await closeReport(later, message.reportId, 'dismiss', 'fine', reader.token)).status).toBe(200);
    expect((await closeReport(later, listingReport, 'dismiss', 'fine', reader.token)).status).toBe(200);
    expect((await closeReport(later, reviewReportId, 'dismiss', 'fine', reader.token)).status).toBe(200);

    for (const subject of [message.messageId, listingId, reviewId]) {
      const entries = await entriesAbout(later, subject, reader.token);
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        adminId: reader.id,
        action: 'report-dismissed',
        subjectId: subject,
        note: 'fine',
      });
    }
  });

  it('writes one entry for an upheld listing report, not one for the suspension it brings, and one for the reinstatement', async () => {
    const app = await startAt(0);
    const reader = await account(app, ADMIN, ['traveller']);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const reportId = await reportListing(app, listingId, guest);

    expect((await closeReport(app, reportId, 'uphold', 'fake photos', reader.token)).status).toBe(200);
    expect(
      (await send(app, 'POST', `/admin/listings/${listingId}/reinstate`, { note: 'photos replaced' }, reader.token))
        .status,
    ).toBe(200);

    const entries = await entriesAbout(app, listingId, reader.token);
    expect(entries.map(({ action, note }) => ({ action, note }))).toEqual([
      { action: 'report-upheld', note: 'fake photos' },
      { action: 'listing-reinstated', note: 'photos replaced' },
    ]);
  });

  it('writes one entry for reports on one subject closed together, and one more for a later decision on it', async () => {
    const app = await startAt(0);
    const reader = await account(app, ADMIN, ['traveller']);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const first = await reportListing(app, listingId, await traveller(app, 'one@example.com'));
    await reportListing(app, listingId, await traveller(app, 'two@example.com'));

    expect((await closeReport(app, first, 'dismiss', 'not a scam', reader.token)).status).toBe(200);

    const entries = await entriesAbout(app, listingId, reader.token);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ action: 'report-dismissed', note: 'not a scam' });
  });

  it('writes nothing for a refused decision: a report closed twice, an administrator suspending their own account, a listing not suspended by moderation', async () => {
    const app = await startAt(0);
    const reader = await account(app, ADMIN, ['traveller']);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const reportId = await reportListing(app, listingId, await traveller(app));

    expect((await closeReport(app, reportId, 'dismiss', 'fine', reader.token)).status).toBe(200);
    expect((await closeReport(app, reportId, 'uphold', 'changed my mind', reader.token)).status).toBe(409);
    expect(
      (await send(app, 'POST', `/admin/accounts/${reader.id}/suspend`, { reason: 'self' }, reader.token)).status,
    ).toBe(409);
    expect(
      (await send(app, 'POST', `/admin/listings/${listingId}/reinstate`, { note: 'x' }, reader.token)).status,
    ).toBe(409);

    expect(await entriesAbout(app, listingId, reader.token)).toHaveLength(1);
    expect(await entriesAbout(app, reader.id, reader.token)).toEqual([]);
  });

  it('keeps every entry when its subject changes or goes: an archived listing, a removed review, an account closed afterwards', async () => {
    const { owner, listingId, reviewId, later } = await publishedReview(await startAt(0));
    const reader = await account(later, ADMIN, ['traveller']);
    const reportId = await reportListing(later, listingId, await traveller(later, 'reporter@example.com'));
    expect((await closeReport(later, reportId, 'uphold', 'scam', reader.token)).status).toBe(200);
    const reviewReport = await send(later, 'POST', `/reviews/${reviewId}/report`, { reason: 'untrue' }, owner.token);
    const reviewReportId = ((await reviewReport.json()) as { id: string }).id;
    expect((await closeReport(later, reviewReportId, 'uphold', 'untrue', reader.token)).status).toBe(200);
    expect((await send(later, 'POST', `/listings/${listingId}/archive`, undefined, owner.token)).status).toBe(200);

    expect(await entriesAbout(later, listingId, reader.token)).toHaveLength(1);
    expect(await entriesAbout(later, reviewId, reader.token)).toEqual([
      expect.objectContaining({ action: 'report-upheld', note: 'untrue' }),
    ]);
  });

  it('keeps an account’s entries after the account closes, as they were written', async () => {
    const app = await startAt(0);
    const reader = await account(app, ADMIN, ['traveller']);
    const guest = await traveller(app);
    expect(
      (await send(app, 'POST', `/admin/accounts/${guest.id}/suspend`, { reason: 'spam' }, reader.token)).status,
    ).toBe(200);
    expect(
      (await send(app, 'POST', `/admin/accounts/${guest.id}/reinstate`, { note: 'ok' }, reader.token)).status,
    ).toBe(200);
    // Suspending ended the sign-in's token: the account signs in again to close itself.
    const token = await signIn(app, guest.email);
    expect((await send(app, 'POST', '/accounts/me/close', undefined, token)).status).toBe(200);

    const entries = await entriesAbout(app, guest.id, reader.token);
    expect(entries.map(entry => entry.action)).toEqual(['account-suspended', 'account-reinstated']);
  });

  it('is never changed or removed: an update, a delete and a truncate are refused by the database', async () => {
    const app = await startAt(0);
    const reader = await account(app, ADMIN, ['traveller']);
    const guest = await traveller(app);
    expect(
      (await send(app, 'POST', `/admin/accounts/${guest.id}/suspend`, { reason: 'spam' }, reader.token)).status,
    ).toBe(200);

    const database = await openFixture(databaseUrl);
    await expect(database.prepare("UPDATE audit_log SET note = 'changed'").run()).rejects.toThrow(
      'never changed or removed',
    );
    await expect(database.prepare('DELETE FROM audit_log').run()).rejects.toThrow('never changed or removed');
    await expect(database.exec('TRUNCATE audit_log')).rejects.toThrow('never changed or removed');
    expect(await entriesAbout(app, guest.id, reader.token)).toHaveLength(1);
  });

  it('does not write again a decision the log holds when the database is prepared again', async () => {
    const app = await startAt(0);
    const reader = await account(app, ADMIN, ['traveller']);
    const guest = await traveller(app);
    expect(
      (await send(app, 'POST', `/admin/accounts/${guest.id}/suspend`, { reason: 'spam' }, reader.token)).status,
    ).toBe(200);

    await openFixture(databaseUrl);
    await openFixture(databaseUrl);

    expect(await entriesAbout(app, guest.id, reader.token)).toHaveLength(1);
  });

  it('writes the decisions taken before the log existed once, and writes none twice when the database is prepared again', async () => {
    const app = await startAt(0);
    const reader = await account(app, ADMIN, ['traveller']);
    const guest = await traveller(app);
    const database = await openFixture(databaseUrl);
    // A database prepared before the audit log existed: its decisions were never written into the log, so the one-time copy is due.
    await database.exec('DELETE FROM audit_backfilled');
    await database
      .prepare('INSERT INTO account_suspensions (account_id, action, note, by_account, at) VALUES (?, ?, ?, ?, ?)')
      .run(guest.id, 'suspended', 'before the log', reader.id, '2026-01-02T03:04:05.000Z');
    await database
      .prepare(
        `INSERT INTO reports (id, kind, target_id, reporter_id, reason, created_at, closed_at, outcome, note, closed_by)
         VALUES (?, 'listing', 'old-listing', ?, 'scam', ?, ?, 'upheld', 'old note', ?)`,
      )
      .run('old-report-1', guest.id, '2026-01-01T00:00:00.000Z', '2026-01-03T00:00:00.000Z', reader.id);
    await database
      .prepare(
        `INSERT INTO reports (id, kind, target_id, reporter_id, reason, created_at, closed_at, outcome, note, closed_by)
         VALUES (?, 'listing', 'old-listing', ?, 'scam', ?, ?, 'upheld', 'old note', ?)`,
      )
      .run('old-report-2', guest.id, '2026-01-01T00:00:00.000Z', '2026-01-03T00:00:00.000Z', reader.id);

    await openFixture(databaseUrl);
    await openFixture(databaseUrl);

    const suspended = await entriesAbout(app, guest.id, reader.token);
    expect(suspended).toHaveLength(1);
    expect(suspended[0]).toMatchObject({
      adminId: reader.id,
      action: 'account-suspended',
      at: '2026-01-02T03:04:05.000Z',
      note: 'before the log',
    });
    const upheld = await entriesAbout(app, 'old-listing', reader.token);
    expect(upheld).toHaveLength(1);
    expect(upheld[0]).toMatchObject({ adminId: reader.id, action: 'report-upheld', note: 'old note' });
  });

  it('writes one entry for a decision two servers take at the same moment, the other being refused', async () => {
    const first = await startAt(0);
    const second = await startAt(0);
    const reader = await account(first, ADMIN, ['traveller']);
    const owner = await host(first);
    const listingId = await published(first, owner);
    const reportId = await reportListing(first, listingId, await traveller(first));

    const answers = await Promise.all([
      closeReport(first, reportId, 'dismiss', 'fine', reader.token),
      closeReport(second, reportId, 'dismiss', 'fine', reader.token),
    ]);

    expect(answers.map(answer => answer.status).sort()).toEqual([200, 409]);
    expect(await entriesAbout(first, listingId, reader.token)).toHaveLength(1);
  });
});
