import { randomUUID } from 'node:crypto';

import { Client } from 'pg';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;

/**
 * Reviews tells Moderation a published review was reported: the report is opened on the id Reviews answered, of kind review, for the
 * administrators. The stay's two reviews are written, so both are published, before the report is made (ADR 60). The servers are
 * restarted on the same database with a later `CLOCK_OFFSET_DAYS`, which moves the day the reviews are written on.
 */

const ADMIN = 'review-moderator@example.com';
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

async function book(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
  const accepted = await request('POST', '/bookings', { quoteId }, token);
  expect(accepted.status).toBe(202);
  return (await settled(((await accepted.json()) as { operationId: string }).operationId, token)).result!.id;
}

describe('Reviews → Moderation', () => {
  it('opens the report of a published review on the id Reviews answered, of kind review, for the administrators', async () => {
    await start(0);
    const host = await account('review-reports-host-1@example.com', ['host']);
    const traveller = await account('review-reports-traveller-1@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await listing(host.token);
    const stayed = await book(traveller.token, listingId, day(1), day(3));
    await app.stop();

    // On day +8 the stay took place and both of its reviews are written, so the traveller's review is published.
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

    // The host, who did not write the review, reports it: Reviews answers the id of the report.
    const reported = await command(
      'POST',
      `/reviews/${travellerReview}/report`,
      { reason: 'Not a review' },
      host.token,
    );
    expect(reported.status).toBe('SUCCESS');
    const reportId = reported.result!.id;

    let response = await request('GET', `/admin/reports/${reportId}`, undefined, admin.token);
    for (let attempt = 0; response.status === 404 && attempt < 200; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 5));
      response = await request('GET', `/admin/reports/${reportId}`, undefined, admin.token);
    }
    expect(response.status).toBe(200);
    const report = (await response.json()) as Record<string, string>;
    expect(report).toMatchObject({
      id: reportId,
      kind: 'review',
      subjectId: travellerReview,
      reporterId: host.id,
      reason: 'Not a review',
      details: null,
      status: 'open',
      note: null,
      closedBy: null,
      closedAt: null,
    });
    expect(new Date(report.createdAt).toISOString()).toBe(report.createdAt);

    expect((await request('GET', `/admin/reports/${reportId}`, undefined, host.token)).status).toBe(403);
  });
});
