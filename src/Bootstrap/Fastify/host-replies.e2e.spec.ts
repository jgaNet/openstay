import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The host replies once, for good, to a traveller's review of its listing, once the stay's two reviews are published (ADR 62). The
 * servers are restarted on the same database with a later `CLOCK_OFFSET_DAYS`, which moves the day the reviews are written and read on.
 */

const YEAR_SECONDS = 365 * 24 * 60 * 60;
const COMMENT = 'The flat was clean and the host answered every question at once.';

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

type Settled = { status: string; result?: { id: string }; error?: { type: string } };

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

/** The OpenStay day `days` after the machine's today, as the server reads days (UTC). */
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

const REPLY = 'Thank you for the kind words, we are glad the flat was clean and the arrival easy.';
const GUEST_COMMENT = 'The traveller arrived on time, left the flat tidy and was easy to message.';

describe('Reviews: the host replies to a traveller’s review', () => {
  it('replies once to a published review, which shows with the review, and no one else may reply', async () => {
    await start(0);
    const host = await account('replies-host-1@example.com', ['host']);
    const traveller = await account('replies-traveller-1@example.com', ['traveller']);
    const stranger = await account('replies-stranger-1@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const stayed = await book(traveller.token, listingId, day(1), day(3));
    const unpublished = await book(traveller.token, listingId, day(5), day(7));
    await app.stop();

    // On day +8 both stays took place. The first has both reviews written, so it is published; the second has only the traveller's.
    await start(8);
    const ratings = { cleanliness: 5, accuracy: 4, communication: 5, comment: COMMENT };
    const travellerReview = (await command('POST', `/bookings/${stayed}/review`, ratings, traveller.token)).result!.id;
    const guestReview = (
      await command('POST', `/bookings/${stayed}/guest-review`, { rating: 5, comment: GUEST_COMMENT }, host.token)
    ).result!.id;
    const pendingReview = (await command('POST', `/bookings/${unpublished}/review`, ratings, traveller.token)).result!
      .id;

    // Only the host or a manager of the listing's organisation replies; the traveller and a stranger are refused.
    expect(
      (await command('POST', `/reviews/${travellerReview}/reply`, { text: REPLY }, traveller.token)).error?.type,
    ).toBe('NotTheListingHost');
    expect(
      (await command('POST', `/reviews/${travellerReview}/reply`, { text: REPLY }, stranger.token)).error?.type,
    ).toBe('NotTheListingHost');

    // A host's review of a guest has no reply, and a short reply is refused by the review.
    expect((await command('POST', `/reviews/${guestReview}/reply`, { text: REPLY }, host.token)).error?.type).toBe(
      'ReviewNotReplyable',
    );
    expect(
      (await command('POST', `/reviews/${travellerReview}/reply`, { text: 'Too short.' }, host.token)).error?.type,
    ).toBe('InvalidReply');
    expect((await request('POST', `/reviews/${travellerReview}/reply`, {}, host.token)).status).toBe(400);

    // A review of a stay whose reviews are not both written, and before the window closes, is not replied to yet.
    expect((await command('POST', `/reviews/${pendingReview}/reply`, { text: REPLY }, host.token)).error?.type).toBe(
      'ReviewNotPublished',
    );

    // The host replies to the published review: once, and the second reply is refused, by the host or by a manager.
    const replied = await command('POST', `/reviews/${travellerReview}/reply`, { text: REPLY }, host.token);
    expect(replied.status).toBe('SUCCESS');
    expect(
      (await command('POST', `/reviews/${travellerReview}/reply`, { text: `${REPLY} Again.` }, host.token)).error?.type,
    ).toBe('ReviewAlreadyReplied');

    // The reply shows with the review on the listing and on the booking, to anyone who reads them.
    const onListing = (await (await request('GET', `/listings/${listingId}/reviews`)).json()) as {
      id: string;
      reply: { text: string; createdAt: string } | null;
    }[];
    const shown = onListing.find(review => review.id === travellerReview);
    expect(shown?.reply).toEqual({ text: REPLY, createdAt: expect.any(String) });
    expect(onListing.find(review => review.id === pendingReview)).toBeUndefined();
    const onBooking = (await (
      await request('GET', `/bookings/${stayed}/reviews`, undefined, traveller.token)
    ).json()) as { traveller: { reply: { text: string } | null } | null };
    expect(onBooking.traveller?.reply?.text).toBe(REPLY);
    const bookingOfHost = (await (
      await request('GET', `/bookings/${stayed}/reviews`, undefined, host.token)
    ).json()) as { traveller: { reply: { text: string } | null } | null };
    expect(bookingOfHost.traveller?.reply?.text).toBe(REPLY);
    await app.stop();

    // A review with no reply reads a null reply.
    await start(8);
    const unreplied = (await (
      await request('GET', `/bookings/${unpublished}/reviews`, undefined, traveller.token)
    ).json()) as {
      traveller: { id: string; reply: unknown } | null;
    };
    expect(unreplied.traveller).toMatchObject({ id: pendingReview, reply: null });
  });
});

describe('Accounts → Reviews', () => {
  it('a host made through the API is found by the id its sign-up was answered with, and replies to the review of its listing', async () => {
    await start(0);
    const email = 'replies-accounts-host-2@example.com';
    const created = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['host'] });
    const createdId = (await settled(((await created.json()) as { operationId: string }).operationId))
      .result as unknown as string;
    const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
    const token = ((await login.json()) as { token: string }).token;
    expect(((await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string }).id).toBe(
      createdId,
    );
    const traveller = await account('replies-accounts-traveller-2@example.com', ['traveller']);
    const listingId = await listing(token);
    const bookingId = await book(traveller.token, listingId, day(1), day(3));
    await app.stop();

    await start(4);
    const reviewId = (
      await command(
        'POST',
        `/bookings/${bookingId}/review`,
        { cleanliness: 5, accuracy: 4, communication: 5, comment: COMMENT },
        traveller.token,
      )
    ).result!.id;
    expect(
      (await command('POST', `/bookings/${bookingId}/guest-review`, { rating: 4, comment: GUEST_COMMENT }, token))
        .status,
    ).toBe('SUCCESS');
    expect((await command('POST', `/reviews/${reviewId}/reply`, { text: REPLY }, token)).status).toBe('SUCCESS');
    const found = (await (await request('GET', `/listings/${listingId}/reviews`)).json()) as {
      id: string;
      reply: { text: string } | null;
    }[];
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ id: reviewId, reply: { text: REPLY } });
  });
});

describe('Listings → Reviews', () => {
  it('a listing made through the API is found by the id it was answered with, and its host replies to the review of its stay', async () => {
    await start(0);
    const host = await account('replies-listings-host-2@example.com', ['host']);
    const traveller = await account('replies-listings-traveller-2@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const bookingId = await book(traveller.token, listingId, day(1), day(3));
    await app.stop();

    await start(4);
    const reviewId = (
      await command(
        'POST',
        `/bookings/${bookingId}/review`,
        { cleanliness: 5, accuracy: 4, communication: 5, comment: COMMENT },
        traveller.token,
      )
    ).result!.id;
    await command('POST', `/bookings/${bookingId}/guest-review`, { rating: 3, comment: GUEST_COMMENT }, host.token);
    expect((await command('POST', `/reviews/${reviewId}/reply`, { text: REPLY }, host.token)).status).toBe('SUCCESS');
    const found = (await (await request('GET', `/listings/${listingId}/reviews`)).json()) as {
      id: string;
      bookingId: string;
      reply: { text: string } | null;
    }[];
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ id: reviewId, bookingId, reply: { text: REPLY } });
  });
});
