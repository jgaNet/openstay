import { createApplication, Application } from '../app';
import { openFixture, testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const ADMIN = 'admin@example.com';
const SECOND_ADMIN = 'second-admin@example.com';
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
const LOW_RATINGS = { cleanliness: 1, accuracy: 1, communication: 1 };
const COMMENT = 'Clean, quiet and exactly as shown.';
const GUEST_COMMENT = 'The guest arrived on time and left the flat tidy.';
const REPLY = 'Thank you for the kind words about the flat.';
const MESSAGE = 'Is the flat quiet?';
/** A PNG: a file a message may carry. */
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(80, 0x02)]);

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

/** A server on the database, with administrators `ADMIN` and `SECOND_ADMIN`, and OpenStay's clock moved `offsetDays` from the machine's. */
async function startAt(offsetDays: number): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    jobsIntervalSeconds: 60,
    clockOffsetDays: offsetDays,
    adminEmails: `${ADMIN}, ${SECOND_ADMIN}`,
  });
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

/** Books a stay of the listing from `checkIn` to `checkOut` (days from today), and declares it paid by the host. Answers its id. */
async function book(
  app: Application,
  guest: Account,
  listingId: string,
  owner: Account,
  checkIn: number,
  checkOut: number,
) {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(checkIn), checkOut: daysFromToday(checkOut), guests: 2 },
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
 * A stay of days 1 to 4, reviewed by its traveller and answered by its host on the server of day 5, so that the review is
 * published with a reply. Answers the ids of the review and of the host's review of the guest.
 */
async function reviewedStay(app: Application, guest: Account, owner: Account, listingId: string, bookingId: string) {
  const later = await moveClock(app, 5);
  const written = await send(
    later,
    'POST',
    `/bookings/${bookingId}/review`,
    { ...RATINGS, comment: COMMENT },
    guest.token,
  );
  expect(written.status).toBe(201);
  const reviewId = ((await written.json()) as { id: string }).id;
  const guestWritten = await send(
    later,
    'POST',
    `/bookings/${bookingId}/guest-review`,
    { rating: 4, comment: GUEST_COMMENT },
    owner.token,
  );
  expect(guestWritten.status).toBe(201);
  const guestReviewId = ((await guestWritten.json()) as { id: string }).id;
  return { later, reviewId, guestReviewId, listingId };
}

async function listingAs(app: Application, id: string, viewer?: Account) {
  return send(app, 'GET', `/listings/${id}`, undefined, viewer?.token);
}

/** The ids of the listings a search in Lisbon finds. */
async function foundInLisbon(app: Application): Promise<string[]> {
  const found = await send(app, 'GET', '/listings?city=Lisbon');
  expect(found.status).toBe(200);
  return ((await found.json()) as { id: string }[]).map(listing => listing.id);
}

async function reportListing(app: Application, listingId: string, reporter: Account): Promise<string> {
  const response = await send(app, 'POST', `/listings/${listingId}/report`, { reason: 'scam' }, reporter.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** Closes a report as an administrator: `uphold` or `dismiss`. */
async function closeReport(app: Application, id: string, decision: 'uphold' | 'dismiss', note: string, token: string) {
  return send(app, 'POST', `/admin/reports/${id}/${decision}`, { note }, token);
}

/** The open reports of the queue, as an administrator reads them. */
async function queue(app: Application, token: string): Promise<{ id: string }[]> {
  const response = await send(app, 'GET', '/admin/reports', undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as { id: string }[];
}

/** How many moderation decisions were written for a listing: the fact behind what the listing reads. */
async function moderationsOf(listingId: string): Promise<number> {
  const database = await openFixture(databaseUrl);
  const row = await database
    .prepare('SELECT COUNT(*) AS count FROM listing_moderation WHERE listing_id = ?')
    .get<{ count: number }>(listingId);
  return row!.count;
}

/** A listing upheld on a report of it by a traveller, as an administrator. Answers the listing's id. */
async function upheldListing(app: Application, owner: Account, admin: Account): Promise<string> {
  const listingId = await published(app, owner);
  const reportId = await reportListing(app, listingId, await traveller(app, 'reporter@example.com'));
  expect((await closeReport(app, reportId, 'uphold', 'The listing is a scam.', admin.token)).status).toBe(200);
  return listingId;
}

describe('upholding a listing report', () => {
  it('suspends the listing by moderation: nobody finds, quotes or sees it but its host, and its bookings stay as they are', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const bookingId = await book(app, guest, listingId, owner, 1, 4);
    const admin = await traveller(app, ADMIN);
    const reportId = await reportListing(app, listingId, await traveller(app, 'reporter@example.com'));

    expect((await closeReport(app, reportId, 'uphold', 'The listing is a scam.', admin.token)).status).toBe(200);

    expect((await listingAs(app, listingId)).status).toBe(404);
    expect((await listingAs(app, listingId, guest)).status).toBe(404);
    expect(await foundInLisbon(app)).toEqual([]);
    const quote = await send(
      app,
      'POST',
      '/quotes',
      { listingId, checkIn: daysFromToday(10), checkOut: daysFromToday(12), guests: 2 },
      guest.token,
    );
    expect(quote.status).toBe(404);
    expect(await (await listingAs(app, listingId, owner)).json()).toMatchObject({
      status: 'suspended',
      suspendedBy: 'moderation',
    });
    expect(await (await send(app, 'GET', `/bookings/${bookingId}`, undefined, guest.token)).json()).toMatchObject({
      status: 'confirmed',
    });
  });

  it('refuses the host to publish the listing again, and lets it be archived', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const listingId = await upheldListing(app, owner, await traveller(app, ADMIN));

    expect((await send(app, 'POST', `/listings/${listingId}/publish`, undefined, owner.token)).status).toBe(409);
    expect((await send(app, 'POST', `/listings/${listingId}/archive`, undefined, owner.token)).status).toBe(200);
    expect(await (await listingAs(app, listingId, owner)).json()).toMatchObject({
      status: 'archived',
      suspendedBy: null,
    });
  });

  it('refuses the managers of the listing’s organisation to publish it again, as it refuses the host', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const manager = await account(app, 'manager@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const organisation = await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, owner.token);
    const organisationId = ((await organisation.json()) as { id: string }).id;
    expect(
      (
        await send(
          app,
          'POST',
          `/organisations/${organisationId}/members`,
          { email: manager.email, role: 'manager' },
          owner.token,
        )
      ).status,
    ).toBe(201);
    expect(
      (await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId }, owner.token)).status,
    ).toBe(200);
    const reportId = await reportListing(app, listingId, await traveller(app, 'reporter@example.com'));
    expect(
      (await closeReport(app, reportId, 'uphold', 'Not as shown.', (await traveller(app, ADMIN)).token)).status,
    ).toBe(200);

    expect((await send(app, 'POST', `/listings/${listingId}/publish`, undefined, manager.token)).status).toBe(409);
  });

  it('suspends a listing its host had suspended, which then reads as suspended by moderation', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const reportId = await reportListing(app, listingId, await traveller(app, 'reporter@example.com'));
    expect((await send(app, 'POST', `/listings/${listingId}/suspend`, undefined, owner.token)).status).toBe(200);
    expect(await (await listingAs(app, listingId, owner)).json()).toMatchObject({ suspendedBy: 'host' });

    expect(
      (await closeReport(app, reportId, 'uphold', 'Not as shown.', (await traveller(app, ADMIN)).token)).status,
    ).toBe(200);

    expect(await (await listingAs(app, listingId, owner)).json()).toMatchObject({
      status: 'suspended',
      suspendedBy: 'moderation',
    });
  });

  it('leaves an archived listing archived, and reads it as not suspended', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const reportId = await reportListing(app, listingId, await traveller(app, 'reporter@example.com'));
    expect((await send(app, 'POST', `/listings/${listingId}/archive`, undefined, owner.token)).status).toBe(200);

    expect(
      (await closeReport(app, reportId, 'uphold', 'Not as shown.', (await traveller(app, ADMIN)).token)).status,
    ).toBe(200);

    expect(await (await listingAs(app, listingId, owner)).json()).toMatchObject({
      status: 'archived',
      suspendedBy: null,
    });
    expect(await moderationsOf(listingId)).toBe(0);
  });

  it('changes nothing when the report is dismissed: the listing stays published and found', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const reportId = await reportListing(app, listingId, await traveller(app, 'reporter@example.com'));

    expect(
      (await closeReport(app, reportId, 'dismiss', 'Looks fine.', (await traveller(app, ADMIN)).token)).status,
    ).toBe(200);

    expect(await (await listingAs(app, listingId)).json()).toMatchObject({ status: 'published', suspendedBy: null });
    expect(await foundInLisbon(app)).toEqual([listingId]);
  });

  it('closes every open report on the listing, and suspends it once', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const listingId = await published(app, owner);
    await reportListing(app, listingId, await traveller(app, 'first@example.com'));
    const second = await reportListing(app, listingId, await traveller(app, 'second@example.com'));

    expect(
      (await closeReport(app, second, 'uphold', 'Not as shown.', (await traveller(app, ADMIN)).token)).status,
    ).toBe(200);

    expect(await queue(app, (await traveller(app, SECOND_ADMIN)).token)).toEqual([]);
    expect(await moderationsOf(listingId)).toBe(1);
  });

  it('is decided once when two administrators uphold reports of one listing at the same moment: one is refused (409)', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const first = await reportListing(app, listingId, await traveller(app, 'first@example.com'));
    const second = await reportListing(app, listingId, await traveller(app, 'second@example.com'));
    const admin = await traveller(app, ADMIN);
    const secondAdmin = await traveller(app, SECOND_ADMIN);

    const answers = await Promise.all([
      closeReport(app, first, 'uphold', 'Not as shown.', admin.token),
      closeReport(app, second, 'uphold', 'Not as shown.', secondAdmin.token),
    ]);

    expect(answers.map(answer => answer.status).sort()).toEqual([200, 409]);
    expect(await moderationsOf(listingId)).toBe(1);
    expect(await (await listingAs(app, listingId, owner)).json()).toMatchObject({ suspendedBy: 'moderation' });
  });
});

describe('reinstating a listing', () => {
  it('publishes a listing an administrator reinstates again: found and quoted as before', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const guest = await traveller(app);
    const admin = await traveller(app, ADMIN);
    const listingId = await upheldListing(app, owner, admin);

    const reinstated = await send(
      app,
      'POST',
      `/admin/listings/${listingId}/reinstate`,
      { note: 'The listing was checked and is as shown.' },
      admin.token,
    );

    expect(reinstated.status).toBe(200);
    expect(await reinstated.json()).toMatchObject({ id: listingId, status: 'published', suspendedBy: null });
    expect(await foundInLisbon(app)).toEqual([listingId]);
    const quote = await send(
      app,
      'POST',
      '/quotes',
      { listingId, checkIn: daysFromToday(1), checkOut: daysFromToday(4), guests: 2 },
      guest.token,
    );
    expect(quote.status).toBe(201);
    expect(await moderationsOf(listingId)).toBe(2);
  });

  it('is for administrators only: any other signed-in account is refused (403)', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const listingId = await upheldListing(app, owner, await traveller(app, ADMIN));

    const answer = await send(
      app,
      'POST',
      `/admin/listings/${listingId}/reinstate`,
      { note: 'Reinstated.' },
      owner.token,
    );

    expect(answer.status).toBe(403);
  });

  it('refuses a listing that is not suspended by moderation (409), and a note outside 1 to 500 characters (400)', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const admin = await traveller(app, ADMIN);
    const listingId = await published(app, owner);

    expect(
      (await send(app, 'POST', `/admin/listings/${listingId}/reinstate`, { note: 'Reinstated.' }, admin.token)).status,
    ).toBe(409);
    await send(app, 'POST', `/listings/${listingId}/suspend`, undefined, owner.token);
    expect(
      (await send(app, 'POST', `/admin/listings/${listingId}/reinstate`, { note: 'Reinstated.' }, admin.token)).status,
    ).toBe(409);
    const upheld = await upheldListing(app, owner, admin);
    expect((await send(app, 'POST', `/admin/listings/${upheld}/reinstate`, { note: '' }, admin.token)).status).toBe(
      400,
    );
    expect(
      (await send(app, 'POST', `/admin/listings/${upheld}/reinstate`, { note: 'x'.repeat(501) }, admin.token)).status,
    ).toBe(400);
  });

  it('answers 404 for a listing that does not exist', async () => {
    const app = await startAt(0);
    const admin = await traveller(app, ADMIN);

    const answer = await send(
      app,
      'POST',
      '/admin/listings/00000000-0000-0000-0000-000000000000/reinstate',
      { note: 'Reinstated.' },
      admin.token,
    );

    expect(answer.status).toBe(404);
  });
});

describe('upholding a review', () => {
  it('removes an upheld review from every read, its author’s included, with its reply, and refuses it again', async () => {
    const app0 = await startAt(0);
    const owner = await host(app0);
    const guest = await traveller(app0);
    const listingId = await published(app0, owner);
    const bookingId = await book(app0, guest, listingId, owner, 1, 4);
    const { later, reviewId, guestReviewId } = await reviewedStay(app0, guest, owner, listingId, bookingId);
    expect((await send(later, 'POST', `/reviews/${reviewId}/reply`, { text: REPLY }, owner.token)).status).toBe(201);
    const reviewer = await traveller(later, 'reporter@example.com');
    const reported = await send(later, 'POST', `/reviews/${reviewId}/report`, { reason: 'Unfair.' }, reviewer.token);
    const reportId = ((await reported.json()) as { id: string }).id;
    const admin = await traveller(later, ADMIN);

    expect((await closeReport(later, reportId, 'uphold', 'The review is unfair.', admin.token)).status).toBe(200);

    expect(await (await send(later, 'GET', `/listings/${listingId}/reviews`)).json()).toEqual([]);
    expect(await (await send(later, 'GET', `/listings/${listingId}/reviews`, undefined, guest.token)).json()).toEqual(
      [],
    );
    const ofStay = (await (
      await send(later, 'GET', `/bookings/${bookingId}/reviews`, undefined, guest.token)
    ).json()) as {
      traveller: unknown;
      host: { id: string } | null;
    };
    expect(ofStay.traveller).toBeNull();
    expect(ofStay.host?.id).toBe(guestReviewId);
    expect(await (await listingAs(later, listingId)).json()).toMatchObject({ rating: null });
    expect(await (await send(later, 'GET', `/hosts/${owner.id}/rating`)).json()).toEqual({ overall: null, count: 0 });
    expect(
      (await send(later, 'POST', `/bookings/${bookingId}/review`, { ...RATINGS, comment: COMMENT }, guest.token))
        .status,
    ).toBe(409);
    expect(
      (await send(later, 'POST', `/reviews/${reviewId}/report`, { reason: 'Unfair.' }, reviewer.token)).status,
    ).toBe(404);
    expect((await send(later, 'POST', `/reviews/${reviewId}/reply`, { text: REPLY }, owner.token)).status).toBe(404);
  });

  it('removes an upheld review of a guest from the guest reviews of the traveller and the stay', async () => {
    const app0 = await startAt(0);
    const owner = await host(app0);
    const guest = await traveller(app0);
    const listingId = await published(app0, owner);
    const bookingId = await book(app0, guest, listingId, owner, 1, 4);
    const { later, guestReviewId } = await reviewedStay(app0, guest, owner, listingId, bookingId);
    const reviewer = await traveller(later, 'reporter@example.com');
    const reportId = (
      (await (
        await send(later, 'POST', `/reviews/${guestReviewId}/report`, { reason: 'Unfair.' }, reviewer.token)
      ).json()) as { id: string }
    ).id;

    expect(
      (await closeReport(later, reportId, 'uphold', 'Not fair.', (await traveller(later, ADMIN)).token)).status,
    ).toBe(200);

    expect(
      await (await send(later, 'GET', `/accounts/${guest.id}/guest-reviews`, undefined, guest.token)).json(),
    ).toEqual([]);
    expect(
      (await (await send(later, 'GET', `/bookings/${bookingId}/reviews`, undefined, owner.token)).json()) as {
        host: unknown;
      },
    ).toMatchObject({ host: null });
  });

  it('leaves the ratings of the reviews that remain, one by one as they are upheld', async () => {
    const app0 = await startAt(0);
    const owner = await host(app0);
    const guest = await traveller(app0);
    const listingId = await published(app0, owner);
    const first = await book(app0, guest, listingId, owner, 1, 4);
    const second = await book(app0, guest, listingId, owner, 6, 9);
    const later = await moveClock(app0, 10);
    const writtenFirst = await send(
      later,
      'POST',
      `/bookings/${first}/review`,
      { ...RATINGS, comment: COMMENT },
      guest.token,
    );
    const writtenSecond = await send(
      later,
      'POST',
      `/bookings/${second}/review`,
      { ...LOW_RATINGS, comment: COMMENT },
      guest.token,
    );
    expect(writtenFirst.status).toBe(201);
    expect(writtenSecond.status).toBe(201);
    const secondReviewId = ((await writtenSecond.json()) as { id: string }).id;
    for (const bookingId of [first, second]) {
      const answer = await send(
        later,
        'POST',
        `/bookings/${bookingId}/guest-review`,
        { rating: 4, comment: GUEST_COMMENT },
        owner.token,
      );
      expect(answer.status).toBe(201);
    }
    expect(await (await listingAs(later, listingId)).json()).toMatchObject({
      rating: { cleanliness: 3, accuracy: 2.5, communication: 2, overall: 2.5, count: 2 },
    });
    expect(await (await send(later, 'GET', `/hosts/${owner.id}/rating`)).json()).toEqual({ overall: 2.5, count: 2 });

    const reviewer = await traveller(later, 'reporter@example.com');
    const reportId = (
      (await (
        await send(later, 'POST', `/reviews/${secondReviewId}/report`, { reason: 'Unfair.' }, reviewer.token)
      ).json()) as { id: string }
    ).id;
    expect(
      (await closeReport(later, reportId, 'uphold', 'Not fair.', (await traveller(later, ADMIN)).token)).status,
    ).toBe(200);

    expect(await (await listingAs(later, listingId)).json()).toMatchObject({
      rating: { cleanliness: 5, accuracy: 4, communication: 3, overall: 4, count: 1 },
    });
    expect(await (await send(later, 'GET', `/hosts/${owner.id}/rating`)).json()).toEqual({ overall: 4, count: 1 });
    const found = (await (await send(later, 'GET', '/listings?city=Lisbon&sort=rating')).json()) as {
      id: string;
      rating: { overall: number } | null;
    }[];
    expect(found.map(listing => listing.rating?.overall)).toEqual([4]);
  });
});

describe('upholding a message', () => {
  it('hides an upheld message from both parties: not read, not unread, its files not served', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const guest = await traveller(app);
    const manager = await account(app, 'manager@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const organisation = await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, owner.token);
    const organisationId = ((await organisation.json()) as { id: string }).id;
    expect(
      (
        await send(
          app,
          'POST',
          `/organisations/${organisationId}/members`,
          { email: manager.email, role: 'manager' },
          owner.token,
        )
      ).status,
    ).toBe(201);
    expect(
      (await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId }, owner.token)).status,
    ).toBe(200);
    const started = await send(app, 'POST', '/conversations', { listingId, text: MESSAGE }, guest.token);
    expect(started.status).toBe(201);
    const conversationId = ((await started.json()) as { id: string }).id;
    const upload = await fetch(
      `${app.address}/${app.apiPrefix}/conversations/${conversationId}/attachments?name=plan.png`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${guest.token}` },
        body: new Uint8Array(PNG),
      },
    );
    expect(upload.status).toBe(201);
    const attachmentId = ((await upload.json()) as { id: string }).id;
    const sent = await send(
      app,
      'POST',
      `/conversations/${conversationId}/messages`,
      { text: 'See the plan.', attachmentIds: [attachmentId] },
      guest.token,
    );
    expect(sent.status).toBe(201);
    const messageId = ((await sent.json()) as { id: string }).id;
    const reported = await send(app, 'POST', `/messages/${messageId}/report`, { reason: 'abusive' }, manager.token);
    expect(reported.status).toBe(201);
    const reportId = ((await reported.json()) as { id: string }).id;
    const unreadBefore = (await (await send(app, 'GET', '/conversations/unread', undefined, owner.token)).json()) as {
      total: number;
    };
    expect(unreadBefore.total).toBe(2);

    expect(
      (await closeReport(app, reportId, 'uphold', 'The message is abusive.', (await traveller(app, ADMIN)).token))
        .status,
    ).toBe(200);

    for (const viewer of [guest, owner, manager]) {
      const read = (await (
        await send(app, 'GET', `/conversations/${conversationId}`, undefined, viewer.token)
      ).json()) as {
        messages: { text: string }[];
      };
      expect(read.messages.map(message => message.text)).toEqual([MESSAGE]);
    }
    expect(
      (await (await send(app, 'GET', '/conversations/unread', undefined, owner.token)).json()) as { total: number },
    ).toEqual({ total: 1 });
    expect((await send(app, 'GET', `/attachments/${attachmentId}`, undefined, guest.token)).status).toBe(404);
    expect((await send(app, 'GET', `/attachments/${attachmentId}`, undefined, owner.token)).status).toBe(404);
    expect((await send(app, 'POST', `/messages/${messageId}/report`, { reason: 'abusive' }, owner.token)).status).toBe(
      404,
    );
  });
});
