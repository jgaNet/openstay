import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;

/**
 * Suspicious accounts on two servers sharing one database (feature 68, ADR 71): a traveller cancelling more than 3 bookings in 24 hours, or sending the same first message
 * to more than 5 hosts in an hour, is flagged for the administrators named in ADMIN_EMAILS, at most once of a kind a day, and nothing
 * else changes for it. The clock runs CLOCK_OFFSET_DAYS ahead, so a flag's `at` is Akoste's time, not the machine's.
 */
const ADMIN = 'flags-admin@example.com';
const OFFSET_DAYS = 3;
const DAY_MS = 86_400_000;

let databaseUrl: string;
let app: FastifyApplication;
let second: FastifyApplication;
let api: string;
let admin: Person;
let secondApi: string;
beforeAll(async () => {
  databaseUrl = await createEphemeralUrl();
  app = await createApplication({ databaseUrl, adminEmails: ADMIN, clockOffsetDays: OFFSET_DAYS });
  administrators = administratorSignUp(databaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
  admin = await account(ADMIN, ['traveller']);
  // A second server on the same database: a flag is still raised once.
  second = await createApplication({ databaseUrl, adminEmails: ADMIN, clockOffsetDays: OFFSET_DAYS });
  await second.start(0);
  secondApi = `${second.address}/${second.apiPrefix}`;
});
afterAll(async () => {
  await second.stop();
  await app.stop();
});

const request = (method: string, path: string, body?: unknown, token?: string, base = api) =>
  fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: { id: string }; error?: string };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string, base = api) {
  const accepted = await request(method, path, body, token, base);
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

async function listing(token: string): Promise<string> {
  const body = {
    title: 'A place',
    city: 'Lisbon',
    capacity: 2,
    nightlyPrice: 10000,
    cleaningFee: 0,
    cancellationPolicy: 'flexible',
  };
  const id = (await command('POST', '/listings', body, token)).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

/** The Akoste day `days` after Akoste's today (UTC). */
const day = (days: number) => new Date(Date.now() + (OFFSET_DAYS + days) * DAY_MS).toISOString().slice(0, 10);

async function book(token: string, listingId: string, n: number): Promise<string> {
  const stay = { listingId, checkIn: day(10 + 2 * n), checkOut: day(11 + 2 * n), guests: 2 };
  const quoteId = (await command('POST', '/quotes', stay, token)).result!.id;
  const booked = await command('POST', '/bookings', { quoteId }, token);
  expect(booked.status).toBe('SUCCESS');
  return booked.result!.id;
}

type Flag = { id: string; accountId: string; kind: string; at: string };

const flags = async (token: string): Promise<Flag[]> =>
  (await (await request('GET', '/admin/flags', undefined, token)).json()) as Flag[];

/**
 * The flags of the account, once `count` of them are there: a flag is raised by a reaction, after the fact it reacts to. It is
 * awaited for a time, not a number of reads: under the whole suite's load the reaction comes later than 400 reads.
 */
async function flagsOf(admin: Person, accountId: string, count: number): Promise<Flag[]> {
  for (const until = Date.now() + 30_000; Date.now() < until; ) {
    const mine = (await flags(admin.token)).filter(each => each.accountId === accountId);
    if (mine.length >= count) return mine;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error(`The account ${accountId} never had ${count} flag(s)`);
}

const settle = () => new Promise(resolve => setTimeout(resolve, 500));

describe('suspicious accounts on two servers', () => {
  it('raises one flag for cancellations made at the same moment on two servers', async () => {
    const host = await account('flags-race-host@example.com', ['host']);
    const traveller = await account('flags-race-traveller@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const bookings: string[] = [];
    for (let n = 0; n < 6; n++) bookings.push(await book(traveller.token, listingId, n));

    const outcomes = await Promise.all(
      bookings.map((bookingId, n) =>
        command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller.token, n % 2 ? secondApi : api),
      ),
    );
    expect(outcomes.map(each => each.status)).toEqual(bookings.map(() => 'SUCCESS'));
    await flagsOf(admin, traveller.id, 1);
    await settle();
    expect((await flags(admin.token)).filter(each => each.accountId === traveller.id)).toHaveLength(1);
  }, 60_000);

  it('raises one flag for the same first message sent to many hosts at the same moment on two servers', async () => {
    const traveller = await account('flags-race-writer@example.com', ['traveller']);
    const hosts = await Promise.all(
      [1, 2, 3, 4, 5, 6, 7, 8].map(n => account(`flags-race-host-${n}@example.com`, ['host'])),
    );
    const listings = await Promise.all(hosts.map(each => listing(each.token)));

    const outcomes = await Promise.all(
      listings.map((listingId, n) =>
        command('POST', '/conversations', { listingId, text: 'Free?' }, traveller.token, n % 2 ? secondApi : api),
      ),
    );
    expect(outcomes.map(each => each.status)).toEqual(listings.map(() => 'SUCCESS'));
    await flagsOf(admin, traveller.id, 1);
    await settle();
    expect((await flags(admin.token)).filter(each => each.accountId === traveller.id)).toEqual([
      { id: expect.any(String), accountId: traveller.id, kind: 'same-message', at: expect.any(String) },
    ]);
  }, 60_000);
});
