import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * Suspicious accounts (feature 68, ADR 71): a traveller cancelling more than 3 bookings in 24 hours, or sending the same first message
 * to more than 5 hosts in an hour, is flagged for the administrators named in ADMIN_EMAILS, at most once of a kind a day, and nothing
 * else changes for it. Two servers on one database raise one flag too: `src/Bootstrap/Fastify/suspicious-accounts.e2e.spec.ts`. The clock runs CLOCK_OFFSET_DAYS ahead, so a flag's `at` is Akoste's time, not the machine's.
 */
const ADMIN = 'flags-admin@example.com';
const OFFSET_DAYS = 3;
const DAY_MS = 86_400_000;

let app: FastifyApplication;
let api: string;
let admin: Person;
beforeAll(async () => {
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    adminEmails: ADMIN,
    clockOffsetDays: OFFSET_DAYS,
  });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
  admin = await account(ADMIN, ['traveller']);
});
afterAll(() => app.stop());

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

/** The flags of the account, once `count` of them are there: a flag is raised by a reaction, after the fact it reacts to. */
async function flagsOf(admin: Person, accountId: string, count: number): Promise<Flag[]> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const mine = (await flags(admin.token)).filter(each => each.accountId === accountId);
    if (mine.length >= count) return mine;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error(`The account ${accountId} never had ${count} flag(s)`);
}

const settle = () => new Promise(resolve => setTimeout(resolve, 500));

/** Whether `at` is an instant of Akoste's clock, CLOCK_OFFSET_DAYS ahead of the machine's, between two machine instants. */
const isAkosteTime = (at: string, before: number, after: number) =>
  Date.parse(at) >= before + OFFSET_DAYS * DAY_MS && Date.parse(at) <= after + OFFSET_DAYS * DAY_MS;

describe('GET /v1/admin/flags', () => {
  it('answers 401 to an anonymous caller and 403 to anyone but an administrator', async () => {
    const someone = await account('flags-someone@example.com', ['traveller']);
    expect((await request('GET', '/admin/flags')).status).toBe(401);
    expect((await request('GET', '/admin/flags', undefined, someone.token)).status).toBe(403);
  });
});

describe('Accounts → Moderation', () => {
  it('flags the account by the id Accounts answered, and lets only an account Accounts says is an administrator read it', async () => {
    const host = await account('flags-accounts-host@example.com', ['host']);
    const created = await request('POST', '/accounts', {
      email: 'flags-accounts-traveller@example.com',
      password: 'a-long-password',
      roles: ['traveller'],
    });
    // The sign-up's operation answers the new account's id.
    const signedUp = await settled(((await created.json()) as { operationId: string }).operationId);
    const accountId = signedUp.result as unknown as string;
    const traveller = await loginAs('flags-accounts-traveller@example.com');
    expect(traveller.id).toBe(accountId);

    const listingId = await listing(host.token);
    for (let n = 0; n < 4; n++) {
      const bookingId = await book(traveller.token, listingId, n);
      expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller.token)).status).toBe(
        'SUCCESS',
      );
    }
    const [flag] = await flagsOf(admin, accountId, 1);
    expect(flag).toMatchObject({ accountId, kind: 'many-cancellations' });
    expect((await request('GET', '/admin/flags', undefined, host.token)).status).toBe(403);
  }, 60_000);
});

describe('Booking → Moderation', () => {
  it('counts the cancellations of stays in another country than France as it counts the others, the card fee list being empty (feature 90)', async () => {
    const host = await account('flags-cancel-host-de@example.com', ['host']);
    const traveller = await account('flags-cancel-traveller-de@example.com', ['traveller']);
    const id = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A flat in Berlin',
          city: 'Berlin',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
          country: 'DE',
        },
        host.token,
      )
    ).result!.id;
    await command('POST', `/listings/${id}/publish`, undefined, host.token);
    for (let n = 0; n < 4; n++) {
      const bookingId = await book(traveller.token, id, n);
      expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller.token)).status).toBe(
        'SUCCESS',
      );
    }

    const [flag] = await flagsOf(admin, traveller.id, 1);
    expect(flag).toMatchObject({ accountId: traveller.id, kind: 'many-cancellations' });
  }, 60_000);

  it('flags the traveller at the fourth cancellation in 24 hours, once that day, at the time of that cancellation', async () => {
    const host = await account('flags-cancel-host@example.com', ['host']);
    const traveller = await account('flags-cancel-traveller@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const bookings: string[] = [];
    for (let n = 0; n < 5; n++) bookings.push(await book(traveller.token, listingId, n));
    expect(await (await request('GET', `/bookings/${bookings[0]}`, undefined, traveller.token)).json()).toMatchObject({
      id: bookings[0],
      currency: 'EUR',
    });

    for (const bookingId of bookings.slice(0, 3)) {
      expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller.token)).status).toBe(
        'SUCCESS',
      );
    }
    await settle();
    expect((await flags(admin.token)).filter(each => each.accountId === traveller.id)).toEqual([]);

    const before = Date.now();
    expect((await command('POST', `/bookings/${bookings[3]}/cancel`, undefined, traveller.token)).status).toBe(
      'SUCCESS',
    );
    const after = Date.now();
    const [flag] = await flagsOf(admin, traveller.id, 1);
    expect(flag).toEqual({
      id: expect.any(String),
      accountId: traveller.id,
      kind: 'many-cancellations',
      at: expect.any(String),
    });
    expect(isAkosteTime(flag.at, before, after)).toBe(true);

    // A fifth the same day adds none, and the flagged traveller books and reads as before.
    expect((await command('POST', `/bookings/${bookings[4]}/cancel`, undefined, traveller.token)).status).toBe(
      'SUCCESS',
    );
    await settle();
    expect((await flags(admin.token)).filter(each => each.accountId === traveller.id)).toEqual([flag]);
    await book(traveller.token, listingId, 5);
    expect((await request('GET', '/admin/flags', undefined, traveller.token)).status).toBe(403);
  }, 60_000);

  it('does not count a cancellation by the host', async () => {
    const host = await account('flags-host-cancels@example.com', ['host']);
    const traveller = await account('flags-host-cancelled@example.com', ['traveller']);
    const listingId = await listing(host.token);
    for (let n = 0; n < 4; n++) {
      const bookingId = await book(traveller.token, listingId, n);
      expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, host.token)).status).toBe('SUCCESS');
    }
    await settle();
    expect((await flags(admin.token)).filter(each => each.accountId === traveller.id)).toEqual([]);
  }, 60_000);
});

describe('Messaging → Moderation', () => {
  it('flags the traveller at the sixth host written the same first message in an hour, at the time Messaging kept for it', async () => {
    const traveller = await account('flags-message-traveller@example.com', ['traveller']);
    const hosts = await Promise.all(
      [1, 2, 3, 4, 5, 6, 7].map(n => account(`flags-message-host-${n}@example.com`, ['host'])),
    );
    // Two listings of the first host are one host: five hosts, six conversations, no flag. listings[n + 1] is hosts[n]'s.
    const listings = [await listing(hosts[0].token), ...(await Promise.all(hosts.map(each => listing(each.token))))];
    const start = async (listingId: string, text = 'Is it free next week?') => {
      const written = await command('POST', '/conversations', { listingId, text }, traveller.token);
      expect(written.status).toBe('SUCCESS');
      return written.result!.id;
    };
    for (const listingId of listings.slice(0, 6)) await start(listingId);
    // Another text to a sixth host does not count, and neither does the same text again in a conversation that exists.
    await start(listings[6], 'Something else');
    await start(listings[6]);
    await settle();
    expect((await flags(admin.token)).filter(each => each.accountId === traveller.id)).toEqual([]);

    const conversationId = await start(listings[7]);
    const [flag] = await flagsOf(admin, traveller.id, 1);
    expect(flag).toEqual({
      id: expect.any(String),
      accountId: traveller.id,
      kind: 'same-message',
      at: expect.any(String),
    });
    // The flag is the one the conversation Messaging answered raised: at the time of its first message.
    const conversation = (await (
      await request('GET', `/conversations/${conversationId}`, undefined, traveller.token)
    ).json()) as { travellerId: string; messages: { text: string; sentAt: string }[] };
    expect(conversation.travellerId).toBe(traveller.id);
    expect(flag.at).toBe(conversation.messages[0].sentAt);
    expect(isAkosteTime(flag.at, Date.now() - 60_000, Date.now())).toBe(true);
  }, 60_000);
});

async function loginAs(email: string): Promise<Person> {
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}
