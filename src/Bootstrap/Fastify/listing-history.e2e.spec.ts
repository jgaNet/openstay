import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;

/**
 * A listing's history (ADR 167): what happened at it, newest first — its own changes, its bookings, the reviews of its stays, its
 * claims and the reports about it — each read from the context that keeps it, on the ids those contexts answered, and told as its
 * host side, one of its travellers or an administrator reads it. The servers are restarted on the same database with a later
 * `CLOCK_OFFSET_DAYS`, which is how a stay becomes one that took place, to be reviewed and claimed about.
 */
const ADMIN = 'history-admin@example.com';
const YEAR_SECONDS = 365 * 24 * 60 * 60;

let databaseUrl: string;
let app: FastifyApplication;
let api: string;

async function start(clockOffsetDays: number) {
  app = await createApplication({ databaseUrl, clockOffsetDays, adminEmails: ADMIN, paymentTtlSeconds: YEAR_SECONDS });
  administrators = administratorSignUp(databaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
}

beforeAll(async () => {
  databaseUrl = await createEphemeralUrl();
});
afterEach(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: { id: string }; error?: string };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

type Person = { token: string; id: string };

async function account(email: string, roles: string[]): Promise<Person> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  return signIn(email);
}

async function signIn(email: string): Promise<Person> {
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

/** The Akoste day `days` after the machine's today, as the server reads days (UTC). */
function day(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

async function book(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
  const accepted = await request('POST', '/bookings', { quoteId }, token);
  expect(accepted.status).toBe(202);
  return (await settled(((await accepted.json()) as { operationId: string }).operationId, token)).result!.id;
}

type Entry = {
  at: string | null;
  about: string;
  fact: string;
  by: { role: string; id: string | null; name: string | null };
  bookingId: string | null;
  details: Record<string, unknown>;
};
type History = { listingId: string; title: string; readAs: string; entries: Entry[] };

async function history(
  listingId: string,
  token?: string,
): Promise<{ status: number; body: History & { error?: string } }> {
  const response = await request('GET', `/listings/${listingId}/history`, undefined, token);
  return { status: response.status, body: (await response.json()) as History & { error?: string } };
}

/** The listing the first case makes, which the second reads on. */
let sharedListingId: string;
/** The report the first case makes about it, which the second upholds. */
let sharedReportId: string;

const facts = (body: History) => body.entries.map(entry => entry.fact);

describe('Booking → Listings, Reviews → Listings, Support → Listings, Moderation → Listings, Accounts → Listings', () => {
  it('tells what happened at a listing, as its host, each of its travellers and an administrator read it', async () => {
    await start(0);
    const host = await account('history-host@example.com', ['host']);
    const ana = await account('history-ana@example.com', ['traveller']);
    const bob = await account('history-bob@example.com', ['traveller']);
    const stranger = await account('history-stranger@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    await command(
      'PUT',
      '/accounts/me/passport',
      { firstName: 'Ana', lastName: 'Lima', presentation: '', languages: [], city: 'Porto' },
      ana.token,
    );

    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A flat by the harbour',
          city: 'Lisbon',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id;
    await command('POST', `/listings/${listingId}/publish`, undefined, host.token);
    sharedListingId = listingId;
    const anaStay = await book(ana.token, listingId, day(1), day(3));
    const bobStay = await book(bob.token, listingId, day(20), day(22));
    await app.stop();

    // On day +4 Ana's stay took place: she reviews it and opens a claim.
    await start(4);
    const ratings = {
      cleanliness: 5,
      accuracy: 4,
      communication: 5,
      comment: 'Clean, bright and quiet, as described.',
    };
    expect((await command('POST', `/bookings/${anaStay}/review`, ratings, ana.token)).status).toBe('SUCCESS');
    const claimed = await request(
      'POST',
      `/bookings/${anaStay}/claims`,
      { amount: 5000, description: 'The window of the bedroom was broken.' },
      ana.token,
    );
    expect(claimed.status).toBe(200);
    const reported = await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, stranger.token);
    expect(reported.status).toBe(201);
    sharedReportId = ((await reported.json()) as { id: string }).id;

    // Nobody signed in is refused at once; a listing that is not there is not found; a stranger is refused by the listing's rule.
    expect((await history(listingId)).status).toBe(401);
    expect((await history('no-such-listing', host.token)).status).toBe(404);
    const refused = await history(listingId, stranger.token);
    expect(refused.status).toBe(403);
    expect(refused.body.error).toBe('ListingHistoryNotYours');

    // The host reads everything but the report, newest first, each traveller by first name and initial.
    const asHost = await history(listingId, host.token);
    expect(asHost.status).toBe(200);
    expect(asHost.body).toMatchObject({ listingId, title: 'A flat by the harbour', readAs: 'host' });
    expect(facts(asHost.body)).toEqual(
      expect.arrayContaining(['ListingDrafted', 'ListingPublished', 'BookingConfirmed', 'StayReviewed', 'ClaimOpened']),
    );
    expect(facts(asHost.body)).not.toContain('ListingReported');
    expect(facts(asHost.body).slice(-2)).toEqual(['ListingPublished', 'ListingDrafted']);
    expect(asHost.body.entries.find(entry => entry.fact === 'StayReviewed')).toMatchObject({
      about: 'review',
      bookingId: anaStay,
      by: { role: 'traveller', id: ana.id, name: 'Ana L.' },
    });
    expect(asHost.body.entries.filter(entry => entry.about === 'booking').map(entry => entry.bookingId)).toEqual(
      expect.arrayContaining([anaStay, bobStay]),
    );

    // Ana reads her own stay, never Bob's, nor the listing's own changes.
    const asAna = await history(listingId, ana.token);
    expect(asAna.body.readAs).toBe('traveller');
    expect(new Set(asAna.body.entries.map(entry => entry.bookingId))).toEqual(new Set([anaStay]));
    expect(facts(asAna.body)).toEqual(expect.arrayContaining(['BookingConfirmed', 'StayReviewed', 'ClaimOpened']));

    // The administrator reads the report too, its author named in full.
    const asAdmin = await history(listingId, admin.token);
    expect(asAdmin.body.readAs).toBe('administrator');
    expect(asAdmin.body.entries.find(entry => entry.fact === 'ListingReported')).toMatchObject({
      about: 'report',
      by: { role: 'account', id: stranger.id },
      details: { reason: 'scam' },
    });
    expect(asAdmin.body.entries.find(entry => entry.fact === 'StayReviewed')?.by.name).toBe('Ana Lima');
  });

  it('tells the host Akoste’s decision about its listing, and the traveller with a stay to come too, never who made it', async () => {
    await start(0);
    const host = await signIn('history-host@example.com');
    const bob = await signIn('history-bob@example.com');
    const admin = await signIn(ADMIN);
    const id = sharedListingId;

    const reportId = sharedReportId;
    expect(
      (await request('POST', `/admin/reports/${reportId}/uphold`, { note: 'Confirmed' }, admin.token)).status,
    ).toBe(200);

    let asHost = await history(id, host.token);
    for (let attempt = 0; !facts(asHost.body).includes('ListingSuspendedByModeration') && attempt < 200; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
      asHost = await history(id, host.token);
    }
    expect(asHost.body.entries.find(entry => entry.fact === 'ListingSuspendedByModeration')).toMatchObject({
      about: 'listing',
      by: { role: 'akoste', id: null, name: null },
    });
    expect(facts(asHost.body)).not.toContain('ReportUpheld');

    // Bob holds a stay to come: he reads the suspension, as Akoste's.
    const asBob = await history(id, bob.token);
    expect(asBob.body.entries.find(entry => entry.fact === 'ListingSuspendedByModeration')).toMatchObject({
      by: { role: 'akoste', id: null },
    });

    // The administrator reads the report and its decision, by whom.
    const asAdmin = await history(id, admin.token);
    expect(asAdmin.body.entries.find(entry => entry.fact === 'ReportUpheld')).toMatchObject({
      by: { role: 'administrator', id: admin.id },
      details: { note: 'Confirmed' },
    });
  });
});
