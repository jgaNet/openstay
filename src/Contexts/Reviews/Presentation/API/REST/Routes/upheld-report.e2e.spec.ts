import { randomUUID } from 'node:crypto';

import { Client } from 'pg';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;

/**
 * Moderation tells Reviews a report was upheld: the review is removed from every list and from the ratings, for everyone, and its
 * author cannot write it again (feature 65). The other review of the stay is left as it was. The servers are restarted on the same
 * database with a later `CLOCK_OFFSET_DAYS`, which moves the day the reviews are written on.
 */

const ADMIN = 'upheld-moderator@example.com';
const YEAR_SECONDS = 365 * 24 * 60 * 60;
const COMMENT = 'The flat was clean and the host answered every question at once.';
const GUEST_COMMENT = 'The traveller arrived on time, left the flat tidy and was easy to message.';

let databaseUrl: string;
let databaseName: string;
let app: FastifyApplication;
let api: string;

/**
 * A database of its own on the test server, which the two servers of this test share. It is made here, on the server the tests use
 * (`TEST_DATABASE_URL`, else `DATABASE_URL`), because an end-to-end test may import only Bootstrap and libraries.
 */
async function createDatabase(): Promise<{ url: string; name: string }> {
  const url = new URL(
    process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || 'postgresql://postgres@127.0.0.1:55432/postgres',
  );
  const name = `akoste_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Client({ connectionString: url.toString() });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }
  url.pathname = `/${name}`;
  return { url: url.toString(), name };
}

async function dropDatabase(name: string): Promise<void> {
  const url = new URL(
    process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || 'postgresql://postgres@127.0.0.1:55432/postgres',
  );
  const admin = new Client({ connectionString: url.toString() });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  } finally {
    await admin.end();
  }
}

async function start(clockOffsetDays: number) {
  app = await createApplication({
    databaseUrl,
    clockOffsetDays,
    paymentTtlSeconds: YEAR_SECONDS,
    adminEmails: ADMIN,
  });
  administrators = administratorSignUp(databaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
}

beforeAll(async () => {
  ({ url: databaseUrl, name: databaseName } = await createDatabase());
});
afterEach(() => app.stop());
afterAll(() => dropDatabase(databaseName));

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

/**
 * Waits for the removal to reach Reviews: the upheld decision is answered at once, and Moderation's word is carried to Reviews after
 * its commit, so the reads that show the removal wait for it.
 */
async function until(check: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('The removal never reached Reviews');
}

async function book(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
  const accepted = await request('POST', '/bookings', { quoteId }, token);
  expect(accepted.status).toBe(202);
  return (await settled(((await accepted.json()) as { operationId: string }).operationId, token)).result!.id;
}

describe('Moderation → Reviews', () => {
  it('removes an upheld review from every list and from the ratings, and its author cannot write it again', async () => {
    await start(0);
    const host = await account('upheld-host-1@example.com', ['host']);
    const traveller = await account('upheld-traveller-1@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await listing(host.token);
    const stayed = await book(traveller.token, listingId, day(1), day(3));
    await app.stop();

    // On day +8 the stay took place and both of its reviews are written, so both are published.
    await start(8);
    const travellerReview = (
      await command(
        'POST',
        `/bookings/${stayed}/review`,
        { cleanliness: 5, accuracy: 4, communication: 5, comment: COMMENT },
        traveller.token,
      )
    ).result!.id;
    await command('POST', `/bookings/${stayed}/guest-review`, { rating: 5, comment: GUEST_COMMENT }, host.token);

    // The host reports the traveller's review; the administrator reads the report it opened.
    const reportId = (
      await command('POST', `/reviews/${travellerReview}/report`, { reason: 'Not a review' }, host.token)
    ).result!.id;
    let response = await request('GET', `/admin/reports/${reportId}`, undefined, admin.token);
    for (let attempt = 0; response.status === 404 && attempt < 200; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 5));
      response = await request('GET', `/admin/reports/${reportId}`, undefined, admin.token);
    }
    expect(response.status).toBe(200);

    expect(
      ((await (await request('GET', `/listings/${listingId}/reviews`)).json()) as { id: string }[]).map(
        each => each.id,
      ),
    ).toEqual([travellerReview]);

    // The administrator upholds the report: Moderation tells Reviews, which removes the review.
    const upheld = await request(
      'POST',
      `/admin/reports/${reportId}/uphold`,
      { note: 'The review is not about the stay.' },
      admin.token,
    );
    expect(upheld.status).toBe(200);
    await until(
      async () => ((await (await request('GET', `/listings/${listingId}/reviews`)).json()) as unknown[]).length === 0,
    );

    // Removed for everyone, its author included: no list shows it, and the stay's other review is left as it was.
    expect(await (await request('GET', `/listings/${listingId}/reviews`)).json()).toEqual([]);
    const booking = (await (
      await request('GET', `/bookings/${stayed}/reviews`, undefined, traveller.token)
    ).json()) as { traveller: unknown; host: { rating: number } | null };
    expect(booking.traveller).toBeNull();
    expect(booking.host?.rating).toBe(5);
    const guestReviews = (await (
      await request('GET', `/accounts/${traveller.id}/guest-reviews`, undefined, traveller.token)
    ).json()) as { rating: number }[];
    expect(guestReviews.map(each => each.rating)).toEqual([5]);

    // The ratings are those of the reviews that remain: none for the listing and for the host.
    const listed = (await (await request('GET', `/listings/${listingId}`)).json()) as { rating: unknown };
    expect(listed.rating).toBeNull();
    expect(await (await request('GET', `/hosts/${host.id}/rating`)).json()).toEqual({ overall: null, count: 0 });

    // Its author cannot write their one review of the stay again.
    const again = await command(
      'POST',
      `/bookings/${stayed}/review`,
      { cleanliness: 5, accuracy: 5, communication: 5, comment: COMMENT },
      traveller.token,
    );
    expect(again.status).toBe('ERROR');
  });
});

describe('Moderation → Reviews', () => {
  it('removes the review of the report the report command answered, once that report is upheld by its id', async () => {
    await start(0);
    const host = await account('upheld-host-2@example.com', ['host']);
    const traveller = await account('upheld-traveller-2@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await listing(host.token);
    const stayed = await book(traveller.token, listingId, day(1), day(3));
    await app.stop();

    await start(8);
    const travellerReview = (
      await command(
        'POST',
        `/bookings/${stayed}/review`,
        { cleanliness: 5, accuracy: 4, communication: 5, comment: COMMENT },
        traveller.token,
      )
    ).result!.id;
    await command('POST', `/bookings/${stayed}/guest-review`, { rating: 5, comment: GUEST_COMMENT }, host.token);

    const reportId = (
      await command('POST', `/reviews/${travellerReview}/report`, { reason: 'Not a review' }, host.token)
    ).result!.id;
    const upheld = await request(
      'POST',
      `/admin/reports/${reportId}/uphold`,
      { note: 'Not about the stay' },
      admin.token,
    );
    expect(upheld.status).toBe(200);
    await until(
      async () => ((await (await request('GET', `/listings/${listingId}/reviews`)).json()) as unknown[]).length === 0,
    );
    expect(await (await request('GET', `/listings/${listingId}/reviews`)).json()).toEqual([]);
  });
});
