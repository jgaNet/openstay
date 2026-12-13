import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The review rules (feature 61): the published rules, the refusals that name the rule a comment or a reply breaks, and the report of a
 * published review. The servers are restarted on the same database with a later `CLOCK_OFFSET_DAYS`, as the review tests are.
 */

const YEAR_SECONDS = 365 * 24 * 60 * 60;
const COMMENT = 'The flat was clean and the host answered every question at once.';
const GUEST_COMMENT = 'The traveller arrived on time, left the flat tidy and was easy to message.';
const REPLY = 'Thank you for the kind words, we are glad the flat was clean and the arrival easy.';

let databaseUrl: string;
let app: FastifyApplication;
let api: string;

async function start(clockOffsetDays: number) {
  app = await createApplication({ databaseUrl, clockOffsetDays, paymentTtlSeconds: YEAR_SECONDS });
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
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

/** The Port Ouvert day `days` after the machine's today, as the server reads days (UTC). */
function day(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

async function listing(token: string): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      token,
    )
  ).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

async function book(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
  const accepted = await request('POST', '/bookings', { quoteId }, token);
  expect(accepted.status).toBe(202);
  return (await settled(((await accepted.json()) as { operationId: string }).operationId, token)).result!.id;
}

const ratings = (comment: string) => ({ cleanliness: 5, accuracy: 4, communication: 5, comment });

describe('Reviews: the published review rules', () => {
  it('are read by anyone, signed in or not', async () => {
    await start(0);
    const response = await request('GET', '/review-rules');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ minLength: 20, maxLength: 2000, forbidden: ['contact-details', 'links'] });
  });

  it('refuse a review that breaks a rule, naming the first rule it breaks, and count nothing: the author may write it again', async () => {
    await start(0);
    const host = await account('rules-host-1@example.com', ['host']);
    const traveller = await account('rules-traveller-1@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const stayed = await book(traveller.token, listingId, day(1), day(3));
    await app.stop();

    // On day +8 the stay's window is open and the stay took place; nothing is published before both reviews are written.
    await start(8);
    const refused = (comment: string) =>
      command('POST', `/bookings/${stayed}/review`, ratings(comment), traveller.token);
    expect(await refused('See https://example.com for the flat and the host, a good stay.')).toMatchObject({
      status: 'ERROR',
      error: 'LINK',
    });
    expect((await refused('Write to anna.b@mail.example.com about the flat.')).error).toBe('CONTACT_DETAILS');
    expect((await refused('Call 0612345678 now')).error).toBe('COMMENT_TOO_SHORT');
    expect((await refused(`${'x'.repeat(2001)}`)).error).toBe('COMMENT_TOO_LONG');

    const written = await refused('The flat was clean and the host answered every question at once.');
    expect(written.status).toBe('SUCCESS');
    expect((await refused('A second review, which must not replace it.')).error).toBe('StayAlreadyReviewed');
  });

  it('refuse a host’s review of a guest and a host’s reply that break a rule, and accept them once they hold', async () => {
    await start(0);
    const host = await account('rules-host-2@example.com', ['host']);
    const traveller = await account('rules-traveller-2@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const stayed = await book(traveller.token, listingId, day(1), day(3));
    await app.stop();

    await start(8);
    const travellerReview = (await command('POST', `/bookings/${stayed}/review`, ratings(COMMENT), traveller.token))
      .result!.id;

    const guestRefused = await command(
      'POST',
      `/bookings/${stayed}/guest-review`,
      { rating: 5, comment: 'Phone the host on +33 6 12 34 56 78 for the keys.' },
      host.token,
    );
    expect(guestRefused.error).toBe('CONTACT_DETAILS');
    const guest = await command(
      'POST',
      `/bookings/${stayed}/guest-review`,
      { rating: 5, comment: GUEST_COMMENT },
      host.token,
    );
    expect(guest.status).toBe('SUCCESS');

    expect(
      (
        await command(
          'POST',
          `/reviews/${travellerReview}/reply`,
          { text: 'See www.example.com for the house.' },
          host.token,
        )
      ).error,
    ).toBe('LINK');
    expect((await command('POST', `/reviews/${travellerReview}/reply`, { text: REPLY }, host.token)).status).toBe(
      'SUCCESS',
    );
  });
});

describe('Reviews: reporting a published review', () => {
  it('is reported by an account other than its author, once; the review stays as it is for everyone', async () => {
    await start(0);
    const host = await account('reports-host-1@example.com', ['host']);
    const traveller = await account('reports-traveller-1@example.com', ['traveller']);
    const stranger = await account('reports-stranger-1@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const stayed = await book(traveller.token, listingId, day(1), day(3));
    const unpublished = await book(traveller.token, listingId, day(5), day(7));
    await app.stop();

    await start(8);
    const travellerReview = (await command('POST', `/bookings/${stayed}/review`, ratings(COMMENT), traveller.token))
      .result!.id;
    const guestReview = (
      await command('POST', `/bookings/${stayed}/guest-review`, { rating: 5, comment: GUEST_COMMENT }, host.token)
    ).result!.id;
    const pendingReview = (await command('POST', `/bookings/${unpublished}/review`, ratings(COMMENT), traveller.token))
      .result!.id;

    // Only a signed-in account reports; a review that is not published exists for its author alone.
    const anonymous = await request('POST', `/reviews/${travellerReview}/report`, { reason: 'Off topic.' });
    expect(anonymous.status).toBe(401);
    expect(
      (await command('POST', `/reviews/${pendingReview}/report`, { reason: 'Off topic.' }, stranger.token)).error,
    ).toBe('NotFound');
    expect(
      (await command('POST', `/reviews/${pendingReview}/report`, { reason: 'Off topic.' }, traveller.token)).error,
    ).toBe('CannotReportThisReview');

    // The author reports none of their own; a reason out of 1 to 500 characters is refused, and nothing is recorded.
    expect(
      (await command('POST', `/reviews/${travellerReview}/report`, { reason: 'Off topic.' }, traveller.token)).error,
    ).toBe('CannotReportThisReview');
    expect((await command('POST', `/reviews/${travellerReview}/report`, { reason: '' }, host.token)).error).toBe(
      'InvalidReviewReportReason',
    );
    expect((await command('POST', `/reviews/no-such-review/report`, { reason: 'Off topic.' }, host.token)).error).toBe(
      'NotFound',
    );

    // The host reports the traveller's review, and the traveller the host's guest review: each once.
    const reported = await command('POST', `/reviews/${travellerReview}/report`, { reason: 'Off topic.' }, host.token);
    expect(reported.status).toBe('SUCCESS');
    expect(reported.result!.id).toEqual(expect.any(String));
    expect((await command('POST', `/reviews/${travellerReview}/report`, { reason: 'Again.' }, host.token)).error).toBe(
      'ReviewAlreadyReported',
    );
    expect(
      (await command('POST', `/reviews/${guestReview}/report`, { reason: 'Unfair.' }, traveller.token)).status,
    ).toBe('SUCCESS');

    // A reported review stays as it is, for everyone.
    const onListing = (await (await request('GET', `/listings/${listingId}/reviews`)).json()) as { id: string }[];
    expect(onListing.map(review => review.id)).toContain(travellerReview);
  });
});
