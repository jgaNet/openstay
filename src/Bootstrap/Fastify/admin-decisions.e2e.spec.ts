import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;

/**
 * The relationships that carry an administrator's decision to Backoffice, and the upheld reports that reach Listings, Messaging and
 * Reviews. Each test makes the thing in the upstream context through the public HTTP API, keeps the id that request answered (or the
 * id the response gives), and reads the downstream context through the API by that same id. The servers are restarted on the same
 * database with a later `CLOCK_OFFSET_DAYS` where a stay or a claim window must have opened.
 */
const ADMIN = 'admin-decisions-admin@example.com';
const YEAR_SECONDS = 365 * 24 * 60 * 60;

let databaseUrl: string;
let app: FastifyApplication;
let api: string;

async function start(clockOffsetDays: number) {
  app = await createApplication({
    databaseUrl,
    clockOffsetDays,
    adminEmails: ADMIN,
    paymentTtlSeconds: YEAR_SECONDS,
  });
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

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

/** A command of this context, answered at once: 200 with its result, or a refusal named by its rule. */
async function act(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const response = await request(method, path, body, token);
  const payload = (await response.json()) as Record<string, unknown>;
  if (response.status === 200) return { status: 'SUCCESS', result: payload as { id: string } };
  return { status: 'ERROR', error: payload.error as string };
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
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

/** The Akoste day `days` after the machine's today, as the server reads days (UTC). */
function day(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

async function publishedListing(host: Person, city = 'Lisbon'): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A place',
        city,
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      host.token,
    )
  ).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, host.token);
  return id;
}

async function book(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
  const accepted = await request('POST', '/bookings', { quoteId }, token);
  expect(accepted.status).toBe(202);
  return (await settled(((await accepted.json()) as { operationId: string }).operationId, token)).result!.id;
}

/** Reads again until the check passes (or the bound ends), so a reaction that runs after a commit is seen. */
async function until<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (let attempt = 0; attempt < 400 && !done(value); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
    value = await read();
  }
  return value;
}

type Entry = { id: string; at: string; adminId: string; action: string; subjectId: string; note: string | null };

/** The audit entries about a subject, read by an administrator, until one with the action is written. */
async function entriesOf(subjectId: string, token: string, action: string): Promise<Entry[]> {
  return until(
    async () =>
      (await (
        await request('GET', `/admin/audit?subjectId=${encodeURIComponent(subjectId)}`, undefined, token)
      ).json()) as Entry[],
    entries => entries.some(each => each.action === action),
  );
}

async function listingReviewIds(listingId: string): Promise<string[]> {
  const reviews = (await (await request('GET', `/listings/${listingId}/reviews`)).json()) as { id: string }[];
  return reviews.map(each => each.id);
}

const DESCRIPTION = 'The living room window was broken when we arrived.';
const NOTE = 'The host answered and the window was replaced.';

describe('Listings → Backoffice', () => {
  it('writes the entry of a listing an administrator verified, found by the listing id the verification answered', async () => {
    await start(0);
    const host = await account('ad-listing-host@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host);

    const verified = await request(
      'POST',
      `/admin/listings/${listingId}/verify`,
      { note: 'Checked the deeds' },
      admin.token,
    );
    expect(verified.status).toBe(200);
    const { id } = (await verified.json()) as { id: string; verifiedAt: string };
    expect(id).toBe(listingId);

    const entries = await entriesOf(id, admin.token, 'listing-verified');
    expect(entries).toEqual([
      expect.objectContaining({
        action: 'listing-verified',
        subjectId: id,
        adminId: admin.id,
        note: 'Checked the deeds',
      }),
    ]);
  });
});

describe('Moderation → Backoffice', () => {
  it('writes the entry of a report an administrator upheld, found by the reported listing the decision is about', async () => {
    await start(0);
    const host = await account('ad-moderation-host@example.com', ['host']);
    const reporter = await account('ad-moderation-reporter@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host);

    const made = await request('POST', `/listings/${listingId}/report`, { reason: 'unsafe' }, reporter.token);
    expect(made.status).toBe(201);
    const { id: reportId } = (await made.json()) as { id: string };
    expect(reportId).not.toBe(listingId);

    const upheld = await request('POST', `/admin/reports/${reportId}/uphold`, { note: 'Confirmed' }, admin.token);
    expect(upheld.status).toBe(200);

    // The decision is about the reported subject (ReportUpheld's subjectId), so the audit entry is found by the listing id.
    const entries = await entriesOf(listingId, admin.token, 'report-upheld');
    expect(entries.find(each => each.action === 'report-upheld')).toMatchObject({
      adminId: admin.id,
      subjectId: listingId,
      note: 'Confirmed',
    });
  });
});

describe('Pricing → Backoffice', () => {
  it('writes the entry of the exchange rates an administrator set, found by the subject the rates are kept under', async () => {
    await start(0);
    const admin = await account(ADMIN, ['traveller']);

    const set = await request(
      'PUT',
      '/admin/rates',
      { base: 'EUR', rates: { GBP: 0.85, CHF: 0.95, JPY: 160 } },
      admin.token,
    );
    expect(set.status).toBe(200);
    expect(await set.json()).toMatchObject({ base: 'EUR', rates: { GBP: 0.85, CHF: 0.95, JPY: 160 } });

    // The rates have no identity of their own: the response gives none, and the subject is the rates' fixed key.
    const entries = await entriesOf('rates', admin.token, 'rates-set');
    expect(entries.find(each => each.action === 'rates-set')).toMatchObject({
      adminId: admin.id,
      subjectId: 'rates',
      note: null,
    });
  });
});

describe('Regulations → Backoffice', () => {
  it('writes the entry of a city registration rule an administrator set, found by the city the request named', async () => {
    await start(0);
    const admin = await account(ADMIN, ['traveller']);

    const set = await request(
      'PUT',
      '/admin/cities/coimbra/registration',
      { required: true, pattern: '[A-Z]{2}\\d{4}' },
      admin.token,
    );
    expect(set.status).toBe(200);
    expect(await set.json()).toMatchObject({ required: true, pattern: '[A-Z]{2}\\d{4}' });

    // The rule is read by anyone at the city the request named, and its decision is found in the audit log by that same city.
    const read = await request('GET', '/cities/coimbra/registration');
    expect(await read.json()).toMatchObject({ required: true, pattern: '[A-Z]{2}\\d{4}' });

    const entries = await entriesOf('coimbra', admin.token, 'city-registration-set');
    expect(entries.find(each => each.action === 'city-registration-set')).toMatchObject({
      adminId: admin.id,
      subjectId: 'coimbra',
      note: null,
    });
  });
});

describe('Support → Backoffice', () => {
  it('writes the entry of a claim an administrator decided, found by the claim id the opening answered', async () => {
    await start(0);
    const host = await account('ad-claims-host@example.com', ['host']);
    const traveller = await account('ad-claims-traveller@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const bookingId = await book(traveller.token, await publishedListing(host), day(1), day(3));
    await app.stop();

    // On day +4 the stay took place and its claim window is open.
    await start(4);
    const opened = await act(
      'POST',
      `/bookings/${bookingId}/claims`,
      { amount: 300, description: DESCRIPTION },
      traveller.token,
    );
    expect(opened.status).toBe('SUCCESS');
    const claimId = opened.result!.id;
    expect((await act('POST', `/claims/${claimId}/answer`, { text: 'Replaced' }, host.token)).status).toBe('SUCCESS');

    const decided = await act('POST', `/admin/claims/${claimId}/decide`, { outcome: 'host', note: NOTE }, admin.token);
    expect(decided.status).toBe('SUCCESS');

    const entries = await entriesOf(claimId, admin.token, 'claim-decided');
    expect(entries).toEqual([
      expect.objectContaining({ action: 'claim-decided', subjectId: claimId, adminId: admin.id, note: NOTE }),
    ]);
  });
});

describe('Sustainability → Backoffice', () => {
  it('writes the entry of a month’s running costs an administrator entered, found by the month the costs answered', async () => {
    await start(0);
    const admin = await account(ADMIN, ['traveller']);

    const set = await request('PUT', '/admin/running-costs/2026-10', { amount: 50000 }, admin.token);
    expect(set.status).toBe(200);
    const { month } = (await set.json()) as { month: string; amount: number };
    expect(month).toBe('2026-10');

    const entries = await entriesOf(month, admin.token, 'running-costs-set');
    expect(entries.find(each => each.action === 'running-costs-set')).toMatchObject({
      adminId: admin.id,
      subjectId: '2026-10',
      note: null,
    });
  });
});

describe('Moderation → Listings', () => {
  it('suspends the listing an upheld report names, once, and its host reads it suspended by moderation', async () => {
    await start(0);
    const host = await account('ad-upheld-listing-host@example.com', ['host']);
    const traveller = await account('ad-upheld-listing-traveller@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host);

    const made = await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, traveller.token);
    expect(made.status).toBe(201);
    const { id: reportId } = (await made.json()) as { id: string };

    const upheld = await request('POST', `/admin/reports/${reportId}/uphold`, { note: 'Not as shown' }, admin.token);
    expect(upheld.status).toBe(200);

    const read = await until(
      async () => (await request('GET', `/listings/${listingId}`, undefined, host.token)).json(),
      body => (body as { status: string }).status === 'suspended',
    );
    expect(read).toMatchObject({ status: 'suspended', suspendedBy: 'moderation' });
    expect((await request('GET', `/listings/${listingId}`)).status).toBe(404);
    expect((await command('POST', `/listings/${listingId}/publish`, undefined, host.token)).status).toBe('ERROR');
  });
});

describe('Moderation → Messaging', () => {
  it('hides the message an upheld report names from both parties, found by the message id the report was made for', async () => {
    await start(0);
    const host = await account('ad-upheld-message-host@example.com', ['host']);
    const traveller = await account('ad-upheld-message-traveller@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host);
    const conversationId = (
      await command('POST', '/conversations', { listingId, text: 'Hello there' }, traveller.token)
    ).result!.id;
    await command('POST', `/conversations/${conversationId}/messages`, { text: 'Spam to hide' }, traveller.token);

    type Conversation = { messages: { id: string; text: string }[] };
    const readConversation = async (token: string) =>
      (await (await request('GET', `/conversations/${conversationId}`, undefined, token)).json()) as Conversation;
    const message = (await readConversation(host.token)).messages.find(each => each.text === 'Spam to hide')!;

    const reported = await command('POST', `/messages/${message.id}/report`, { reason: 'Spam' }, host.token);
    expect(reported.status).toBe('SUCCESS');
    const upheld = await request(
      'POST',
      `/admin/reports/${reported.result!.id}/uphold`,
      { note: 'Spam confirmed' },
      admin.token,
    );
    expect(upheld.status).toBe(200);

    const seen = await until(
      () => readConversation(traveller.token),
      body => !body.messages.some(each => each.id === message.id),
    );
    expect(seen.messages.map(each => each.id)).not.toContain(message.id);
  });
});

describe('Moderation → Reviews', () => {
  it('removes an upheld review from the listing’s reviews, found by the review id the review command answered', async () => {
    // A database of its own: the review is written on a stay the clock moved past, which the other tests' data must not share.
    databaseUrl = await createEphemeralUrl();
    await start(0);
    const host = await account('ad-upheld-review-host@example.com', ['host']);
    const traveller = await account('ad-upheld-review-traveller@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host);
    const stayed = await book(traveller.token, listingId, day(1), day(3));
    await app.stop();

    // On day +8 the stay took place and its reviews are published.
    await start(8);
    const reviewId = (
      await command(
        'POST',
        `/bookings/${stayed}/review`,
        { cleanliness: 5, accuracy: 4, communication: 5, comment: 'The flat was clean and the host answered at once.' },
        traveller.token,
      )
    ).result!.id;
    await command(
      'POST',
      `/bookings/${stayed}/guest-review`,
      { rating: 5, comment: 'The traveller arrived on time and left the flat tidy.' },
      host.token,
    );
    expect(await listingReviewIds(listingId)).toEqual([reviewId]);

    const reportId = (await command('POST', `/reviews/${reviewId}/report`, { reason: 'Not a review' }, host.token))
      .result!.id;
    const reportSeen = await until(
      async () => (await request('GET', `/admin/reports/${reportId}`, undefined, admin.token)).status,
      status => status === 200,
    );
    expect(reportSeen).toBe(200);

    const upheld = await request('POST', `/admin/reports/${reportId}/uphold`, { note: 'Upheld' }, admin.token);
    expect(upheld.status).toBe(200);

    const remaining = await until(
      () => listingReviewIds(listingId),
      ids => !ids.includes(reviewId),
    );
    expect(remaining).toEqual([]);
  });
});
