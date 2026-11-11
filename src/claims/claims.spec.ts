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
const CLAIM = { amount: 5000, description: 'The shower did not work for the whole stay.' };

interface Account {
  id: string;
  email: string;
  token: string;
}

interface Claim {
  id: string;
  bookingId: string;
  openedBy: 'traveller' | 'host';
  amount: number;
  description: string;
  createdAt: string;
  answer: { text: string; by: string; at: string } | null;
  status: 'open' | 'answered' | 'decided';
  decision: { outcome: string; note: string; amount: number | null; at: string } | null;
  refund: { amount: number; status: string } | null;
}

interface AuditEntry {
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

/** A server on the database, with OpenStay's clock moved `offsetDays` days from the machine's. */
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

async function published(app: Application, host: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, host.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, host.token)).status).toBe(200);
  return id;
}

/**
 * Books a three-night stay of the listing, checking in `checkInDays` days after today (out three nights later), and answers the
 * booking's id. Its payment is declared paid by the host, so the stay is not lapsed and nothing is owed.
 */
async function bookStay(app: Application, guest: Account, host: Account, listingId: string, checkInDays: number) {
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

/**
 * A host with a published listing, and a traveller with a stay of it checking in tomorrow, checking out on day 4. The clock is
 * then moved to `offsetDays` (5 by default, the day after check-out), so the stay has taken place.
 */
async function oneStay(offsetDays = 5) {
  const app = await startAt(0);
  const host = await account(app, 'host@example.com', ['host']);
  const guest = await account(app, 'traveller@example.com', ['traveller']);
  const listingId = await published(app, host);
  const bookingId = await bookStay(app, guest, host, listingId, 1);
  const moved = await moveClock(app, offsetDays);
  return { app: moved, host, guest, listingId, bookingId };
}

/** Makes `member` a `role` of an organisation of the `owner`, and moves the owner's listing into it. */
async function organisedWith(app: Application, owner: Account, listingId: string, members: [Account, string][]) {
  const created = await send(app, 'POST', '/organisations', { name: 'Harbour Stays' }, owner.token);
  expect(created.status).toBe(201);
  const organisationId = ((await created.json()) as { id: string }).id;
  for (const [member, role] of members) {
    const added = await send(
      app,
      'POST',
      `/organisations/${organisationId}/members`,
      { email: member.email, role },
      owner.token,
    );
    expect(added.status).toBe(201);
  }
  const moved = await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId }, owner.token);
  expect(moved.status).toBe(200);
}

async function open(app: Application, bookingId: string, token: string, body: Record<string, unknown> = CLAIM) {
  return send(app, 'POST', `/bookings/${bookingId}/claims`, body, token);
}

/** A claim opened by `token` on the stay, answering its id. */
async function openClaim(app: Application, bookingId: string, token: string): Promise<string> {
  const response = await open(app, bookingId, token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function claimOf(app: Application, claimId: string, token: string): Promise<Claim> {
  const response = await send(app, 'GET', `/claims/${claimId}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Claim;
}

async function decide(
  app: Application,
  claimId: string,
  token: string,
  outcome: string,
  note = 'Checked both accounts.',
) {
  return send(app, 'POST', `/admin/claims/${claimId}/decide`, { outcome, note }, token);
}

async function auditAbout(app: Application, subjectId: string, token: string): Promise<AuditEntry[]> {
  const response = await send(app, 'GET', `/admin/audit?subjectId=${encodeURIComponent(subjectId)}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as AuditEntry[];
}

describe('opening a claim', () => {
  it('is opened by the traveller from the day after check-out, and answers its id; it reads as open, with the traveller as its opener', async () => {
    const { app, guest, bookingId } = await oneStay(5);
    const response = await open(app, bookingId, guest.token);
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };

    expect(await claimOf(app, id, guest.token)).toEqual({
      currency: 'EUR',
      id,
      bookingId,
      openedBy: 'traveller',
      amount: CLAIM.amount,
      description: CLAIM.description,
      createdAt: expect.any(String),
      answer: null,
      status: 'open',
      decision: null,
      refund: null,
    });
  });

  it('is opened by the host side: the host of the listing, and a manager of its organisation, but not a viewer (403)', async () => {
    const { app, host, guest, listingId, bookingId } = await oneStay(5);
    const manager = await account(app, 'manager@example.com', ['host']);
    const viewer = await account(app, 'viewer@example.com', ['host']);
    await organisedWith(app, host, listingId, [
      [manager, 'manager'],
      [viewer, 'viewer'],
    ]);

    expect((await open(app, bookingId, viewer.token)).status).toBe(403);
    const id = await openClaim(app, bookingId, manager.token);
    expect((await claimOf(app, id, manager.token)).openedBy).toBe('host');
    expect((await claimOf(app, id, guest.token)).openedBy).toBe('host');
  });

  it('is refused to anyone else on the stay (404), and to a signed-out caller (401)', async () => {
    const { app, bookingId } = await oneStay(5);
    const stranger = await account(app, 'stranger@example.com', ['traveller']);

    expect((await open(app, bookingId, stranger.token)).status).toBe(404);
    expect((await send(app, 'POST', `/bookings/${bookingId}/claims`, CLAIM)).status).toBe(401);
  });

  it('is not opened on check-out day, when the stay has not yet taken place (409)', async () => {
    const { app, guest, bookingId } = await oneStay(4);
    expect((await open(app, bookingId, guest.token)).status).toBe(409);
  });

  it('is not opened for a stay that was cancelled (409)', async () => {
    const app = await startAt(0);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, host);
    const bookingId = await bookStay(app, guest, host, listingId, 1);
    expect((await send(app, 'POST', `/bookings/${bookingId}/cancel`, undefined, guest.token)).status).toBe(200);
    const moved = await moveClock(app, 5);

    expect((await open(moved, bookingId, guest.token)).status).toBe(409);
  });

  it('is opened on the 14th day after check-out, the last day its window is open', async () => {
    // Checked out on day 4: day 18 is 14 days after it.
    const { app, guest, bookingId } = await oneStay(18);
    expect((await open(app, bookingId, guest.token)).status).toBe(201);
  });

  it('is refused (409) on the 15th day after check-out, when its window has closed', async () => {
    const { app, guest, bookingId } = await oneStay(19);
    expect((await open(app, bookingId, guest.token)).status).toBe(409);
  });

  it('is refused (400) for a description of only spaces, one of more than 2,000 characters, or an amount under 1 cent', async () => {
    const { app, guest, bookingId } = await oneStay(5);

    expect((await open(app, bookingId, guest.token, { ...CLAIM, description: '   ' })).status).toBe(400);
    expect((await open(app, bookingId, guest.token, { ...CLAIM, description: 'x'.repeat(2001) })).status).toBe(400);
    expect((await open(app, bookingId, guest.token, { ...CLAIM, description: '' })).status).toBe(400);
    expect((await open(app, bookingId, guest.token, { ...CLAIM, amount: 0 })).status).toBe(400);
    expect((await open(app, bookingId, guest.token, { ...CLAIM, amount: 1.5 })).status).toBe(400);
  });

  it('takes one claim at a time: none while one is open or answered (409), and another once the first is decided', async () => {
    const { app, host, guest, bookingId } = await oneStay(5);
    const admin = await account(app, ADMIN, ['traveller']);
    const first = await openClaim(app, bookingId, guest.token);

    expect((await open(app, bookingId, guest.token)).status).toBe(409);
    expect((await open(app, bookingId, host.token)).status).toBe(409);
    expect(
      (await send(app, 'POST', `/claims/${first}/answer`, { text: 'We will look at it.' }, host.token)).status,
    ).toBe(200);
    expect((await open(app, bookingId, guest.token)).status).toBe(409);

    expect((await decide(app, first, admin.token, 'host')).status).toBe(200);
    const second = await open(app, bookingId, host.token);
    expect(second.status).toBe(201);
    expect(((await second.json()) as { id: string }).id).not.toBe(first);
  });
});

describe('answering a claim', () => {
  it('is answered once by the other side, and reads as answered, with the answer and who gave it', async () => {
    const { app, host, guest, bookingId } = await oneStay(5);
    const id = await openClaim(app, bookingId, host.token);

    const answered = await send(
      app,
      'POST',
      `/claims/${id}/answer`,
      { text: 'The shower was fixed on day two.' },
      guest.token,
    );
    expect(answered.status).toBe(200);
    const read = await claimOf(app, id, host.token);
    expect(read.status).toBe('answered');
    expect(read.answer).toEqual({
      text: 'The shower was fixed on day two.',
      by: guest.id,
      at: expect.any(String),
    });
    expect(read.decision).toBeNull();
  });

  it('is refused to the side that opened it (403), to a viewer (403), and to a stranger (404)', async () => {
    const { app, host, guest, listingId, bookingId } = await oneStay(5);
    const viewer = await account(app, 'viewer@example.com', ['host']);
    const stranger = await account(app, 'stranger@example.com', ['traveller']);
    await organisedWith(app, host, listingId, [[viewer, 'viewer']]);
    const id = await openClaim(app, bookingId, guest.token);

    expect(
      (await send(app, 'POST', `/claims/${id}/answer`, { text: 'Not for me to answer.' }, guest.token)).status,
    ).toBe(403);
    expect(
      (await send(app, 'POST', `/claims/${id}/answer`, { text: 'Not for me to answer.' }, viewer.token)).status,
    ).toBe(403);
    expect(
      (await send(app, 'POST', `/claims/${id}/answer`, { text: 'Not for me to answer.' }, stranger.token)).status,
    ).toBe(404);
  });

  it('is refused (400) for a text of only spaces, and a second answer is refused (409)', async () => {
    const { app, host, guest, bookingId } = await oneStay(5);
    const id = await openClaim(app, bookingId, guest.token);

    expect((await send(app, 'POST', `/claims/${id}/answer`, { text: '   ' }, host.token)).status).toBe(400);
    expect((await send(app, 'POST', `/claims/${id}/answer`, { text: 'The first answer.' }, host.token)).status).toBe(
      200,
    );
    expect((await send(app, 'POST', `/claims/${id}/answer`, { text: 'A second answer.' }, host.token)).status).toBe(
      409,
    );
  });

  it('is refused (409) once the claim is decided', async () => {
    const { app, host, guest, bookingId } = await oneStay(5);
    const admin = await account(app, ADMIN, ['traveller']);
    const id = await openClaim(app, bookingId, guest.token);
    expect((await decide(app, id, admin.token, 'traveller')).status).toBe(200);

    expect((await send(app, 'POST', `/claims/${id}/answer`, { text: 'Too late to answer.' }, host.token)).status).toBe(
      409,
    );
  });
});

describe('deciding a claim', () => {
  it('is decided once by an administrator, for the traveller, for the host or rejected, with a note, and reads as decided', async () => {
    const { app, host, guest, bookingId } = await oneStay(5);
    const admin = await account(app, ADMIN, ['traveller']);
    const id = await openClaim(app, bookingId, guest.token);
    await send(app, 'POST', `/claims/${id}/answer`, { text: 'The host disagrees.' }, host.token);

    const decided = await decide(app, id, admin.token, 'traveller', 'The photos show the damage.');
    expect(decided.status).toBe(200);
    const read = await claimOf(app, id, guest.token);
    expect(read.status).toBe('decided');
    expect(read.decision).toEqual({
      outcome: 'traveller',
      note: 'The photos show the damage.',
      amount: CLAIM.amount,
      at: expect.any(String),
    });
    expect(read.refund).toBeNull();
    expect(read.answer?.text).toBe('The host disagrees.');
  });

  it('can be rejected, and can be decided while still open', async () => {
    const { app, guest, bookingId } = await oneStay(5);
    const admin = await account(app, ADMIN, ['traveller']);
    const id = await openClaim(app, bookingId, guest.token);

    expect((await decide(app, id, admin.token, 'rejected', 'Nothing in the report supports it.')).status).toBe(200);
    expect((await claimOf(app, id, guest.token)).decision?.outcome).toBe('rejected');
  });

  it('is decided once: a second decision is refused (409) and writes no second audit entry', async () => {
    const { app, guest, bookingId } = await oneStay(5);
    const admin = await account(app, ADMIN, ['traveller']);
    const id = await openClaim(app, bookingId, guest.token);
    expect((await decide(app, id, admin.token, 'host', 'The host is right.')).status).toBe(200);

    expect((await decide(app, id, admin.token, 'traveller', 'Changed my mind.')).status).toBe(409);
    expect((await claimOf(app, id, guest.token)).decision).toEqual(
      expect.objectContaining({ outcome: 'host', note: 'The host is right.' }),
    );
    expect(await auditAbout(app, id, admin.token)).toHaveLength(1);
  });

  it('is written to the audit log as claim-decided, with the administrator and the note', async () => {
    const { app, guest, bookingId } = await oneStay(5);
    const admin = await account(app, ADMIN, ['traveller']);
    const id = await openClaim(app, bookingId, guest.token);
    await decide(app, id, admin.token, 'traveller', 'Decided on the photos.');

    expect(await auditAbout(app, id, admin.token)).toEqual([
      {
        id: expect.any(String),
        at: expect.any(String),
        adminId: admin.id,
        action: 'claim-decided',
        subjectId: id,
        note: 'Decided on the photos.',
      },
    ]);
  });

  it('moves no money: the stay keeps its payment and lists no refund', async () => {
    const { app, guest, bookingId } = await oneStay(5);
    const admin = await account(app, ADMIN, ['traveller']);
    const before = await (await send(app, 'GET', `/bookings/${bookingId}`, undefined, guest.token)).json();
    const id = await openClaim(app, bookingId, guest.token);
    await decide(app, id, admin.token, 'traveller');

    const after = await (await send(app, 'GET', `/bookings/${bookingId}`, undefined, guest.token)).json();
    expect(after).toEqual(before);
    const refunds = await send(app, 'GET', `/bookings/${bookingId}/refunds`, undefined, guest.token);
    expect(await refunds.json()).toEqual([]);
  });

  it('is only made by an administrator: signed out is 401, anyone else 403; the outcome and the note are checked (400)', async () => {
    const { app, guest, bookingId } = await oneStay(5);
    const admin = await account(app, ADMIN, ['traveller']);
    const id = await openClaim(app, bookingId, guest.token);

    expect((await send(app, 'POST', `/admin/claims/${id}/decide`, { outcome: 'host', note: 'x' })).status).toBe(401);
    expect((await decide(app, id, guest.token, 'host')).status).toBe(403);
    expect((await decide(app, id, admin.token, 'both')).status).toBe(400);
    expect((await decide(app, id, admin.token, 'host', '   ')).status).toBe(400);
    expect((await decide(app, id, admin.token, 'host', 'n'.repeat(501))).status).toBe(400);
    expect((await claimOf(app, id, guest.token)).status).toBe('open');
  });

  it('is refused (404) for a claim that does not exist', async () => {
    const { app } = await oneStay(5);
    const admin = await account(app, ADMIN, ['traveller']);
    expect((await decide(app, 'no-such-claim', admin.token, 'host')).status).toBe(404);
  });
});

describe('reading claims', () => {
  it('is read by the traveller, the host side including a viewer, and administrators, and by no one else (404)', async () => {
    const { app, host, guest, listingId, bookingId } = await oneStay(5);
    const viewer = await account(app, 'viewer@example.com', ['host']);
    const admin = await account(app, ADMIN, ['traveller']);
    const stranger = await account(app, 'stranger@example.com', ['traveller']);
    await organisedWith(app, host, listingId, [[viewer, 'viewer']]);
    const id = await openClaim(app, bookingId, guest.token);

    for (const reader of [guest, host, viewer, admin]) {
      expect((await send(app, 'GET', `/claims/${id}`, undefined, reader.token)).status).toBe(200);
      expect((await send(app, 'GET', `/bookings/${bookingId}/claims`, undefined, reader.token)).status).toBe(200);
    }
    expect((await send(app, 'GET', `/claims/${id}`, undefined, stranger.token)).status).toBe(404);
    expect((await send(app, 'GET', `/bookings/${bookingId}/claims`, undefined, stranger.token)).status).toBe(404);
    expect((await send(app, 'GET', `/claims/${id}`)).status).toBe(401);
  });

  it('lists the claims of a stay, the oldest first', async () => {
    const { app, guest, bookingId } = await oneStay(5);
    const admin = await account(app, ADMIN, ['traveller']);
    const first = await openClaim(app, bookingId, guest.token);
    await decide(app, first, admin.token, 'rejected');
    const second = await openClaim(app, bookingId, guest.token);

    const listed = (await (
      await send(app, 'GET', `/bookings/${bookingId}/claims`, undefined, guest.token)
    ).json()) as Claim[];
    expect(listed.map(claim => claim.id)).toEqual([first, second]);
    expect(listed.map(claim => claim.status)).toEqual(['decided', 'open']);
  });

  it('administrators list the open and answered claims, the oldest first, and no decided one; others are refused (403)', async () => {
    const { app, host, guest, bookingId } = await oneStay(5);
    const admin = await account(app, ADMIN, ['traveller']);
    const first = await openClaim(app, bookingId, guest.token);
    await decide(app, first, admin.token, 'traveller');
    const second = await openClaim(app, bookingId, host.token);
    await send(app, 'POST', `/claims/${second}/answer`, { text: 'We disagree with it.' }, guest.token);

    const waiting = (await (await send(app, 'GET', '/admin/claims', undefined, admin.token)).json()) as Claim[];
    expect(waiting.map(claim => [claim.id, claim.status])).toEqual([[second, 'answered']]);
    expect((await send(app, 'GET', '/admin/claims', undefined, guest.token)).status).toBe(403);
    expect((await send(app, 'GET', '/admin/claims')).status).toBe(401);
  });
});
