import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * Test accounts, over HTTP (ADR 212): an administrator marks an account, a host's or a traveller's, as a test account
 * (POST /admin/accounts/{id}/mark-as-tester). A test host's listings exist for test accounts only: anyone else neither finds them
 * nor reads their page, and a quote of one is refused as not found. A test account finds every listing, books the test ones, and
 * is refused the others by the name `NotATestListing`; a test listing is never paid by card (`PaymentOfATestListing`): its host
 * declares the booking paid directly. Booking hears of the mark through Accounts' word, found by the id Accounts answered.
 */
const ADMIN = 'tester-admin@example.com';

let app: FastifyApplication;
let api: string;
let admin: string;
beforeAll(async () => {
  app = await createApplication({ databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()), adminEmails: ADMIN });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
  admin = (await account(ADMIN, ['host'])).token;
});
afterAll(() => app.stop());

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
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

/** Sends a command, follows it to its outcome, and answers the outcome. */
async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

/** Signs an account up and in: its id is the one the sign-up answered, as its operation's result. */
async function account(email: string, roles: string[]): Promise<{ id: string; token: string }> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  const signedUp = (await settled(((await accepted.json()) as { operationId: string }).operationId)).result as unknown;
  const id = typeof signedUp === 'string' ? signedUp : (signedUp as { id: string }).id;
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return { id, token: ((await login.json()) as { token: string }).token };
}

/** Polls a read until `done` holds of it, as the mark reaches Booking through the outbox, after the command answers. */
async function eventually<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (let attempt = 0; attempt < 400 && !done(value); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
    value = await read();
  }
  return value;
}

const DESCRIPTION = {
  title: 'A place to try Akoste on',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
};

async function publishedListing(token: string, city: string): Promise<string> {
  const id = (await command('POST', '/listings', { ...DESCRIPTION, city }, token)).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

const searched = async (city: string, token?: string) =>
  ((await (await request('GET', `/listings?city=${city}`, undefined, token)).json()) as { id: string }[])
    .map(each => each.id)
    .sort();

describe('POST /admin/accounts/{id}/mark-as-tester and /unmark-as-tester', () => {
  it('marks a host and a traveller for an administrator, refuses a repeat by name, and removes the mark', async () => {
    const host = await account('tester-host-1@example.com', ['host']);
    const traveller = await account('tester-traveller-1@example.com', ['traveller']);

    for (const marked of [host, traveller])
      expect(await command('POST', `/admin/accounts/${marked.id}/mark-as-tester`, undefined, admin)).toMatchObject({
        status: 'SUCCESS',
        result: { id: marked.id, tester: true },
      });
    expect(await command('POST', `/admin/accounts/${host.id}/mark-as-tester`, undefined, admin)).toMatchObject({
      status: 'ERROR',
      error: 'AccountIsTester',
    });
    expect(await command('POST', `/admin/accounts/${host.id}/unmark-as-tester`, undefined, admin)).toMatchObject({
      status: 'SUCCESS',
      result: { id: host.id, tester: false },
    });
    expect(await command('POST', `/admin/accounts/${host.id}/unmark-as-tester`, undefined, admin)).toMatchObject({
      status: 'ERROR',
      error: 'AccountNotTester',
    });
  });

  it('answers 403 to anyone but an administrator, 401 to nobody signed in, and 404 for an account that does not exist', async () => {
    const host = await account('tester-host-2@example.com', ['host']);
    expect((await request('POST', `/admin/accounts/${host.id}/mark-as-tester`, undefined, host.token)).status).toBe(
      403,
    );
    expect((await request('POST', `/admin/accounts/${host.id}/mark-as-tester`)).status).toBe(401);
    expect((await request('POST', '/admin/accounts/no-such-account/mark-as-tester', undefined, admin)).status).toBe(
      404,
    );
  });
});

describe('Accounts → Booking', () => {
  it("keeps a test host's listings to test accounts, and a test account to test listings, by the ids Accounts answered", async () => {
    const testHost = await account('tester-rel-host@example.com', ['host']);
    const tester = await account('tester-rel-traveller@example.com', ['traveller']);
    const host = await account('tester-rel-real-host@example.com', ['host']);
    const traveller = await account('tester-rel-real-traveller@example.com', ['traveller']);
    const city = `Test-${Date.now()}`;
    const test = await publishedListing(testHost.token, city);
    const real = await publishedListing(host.token, city);
    const stay = { checkIn: '2027-06-02', checkOut: '2027-06-04', guests: 2 };

    for (const marked of [testHost, tester])
      expect((await command('POST', `/admin/accounts/${marked.id}/mark-as-tester`, undefined, admin)).status).toBe(
        'SUCCESS',
      );
    const found = await eventually(
      () => searched(city, tester.token),
      listings => listings.length === 2,
    );
    expect(found).toEqual([test, real].sort());
    expect(await searched(city)).toEqual([real]);
    expect(await searched(city, traveller.token)).toEqual([real]);

    // Its page, and a quote of it, do not exist for anyone else.
    expect((await request('GET', `/listings/${test}`)).status).toBe(404);
    expect((await request('GET', `/listings/${test}`, undefined, traveller.token)).status).toBe(404);
    expect((await request('GET', `/listings/${test}`, undefined, tester.token)).status).toBe(200);
    expect((await request('GET', `/listings/${test}`, undefined, testHost.token)).status).toBe(200);
    expect(await command('POST', '/quotes', { listingId: test, ...stay }, traveller.token)).toMatchObject({
      status: 'ERROR',
      error: 'NotFound',
    });
    expect(await command('POST', '/quotes', { listingId: real, ...stay }, tester.token)).toMatchObject({
      status: 'ERROR',
      error: 'NotATestListing',
    });

    // Between test accounts, a stay is booked, never paid by card, and declared paid directly by its host.
    const quote = await command('POST', '/quotes', { listingId: test, ...stay }, tester.token);
    expect(quote.status).toBe('SUCCESS');
    const booking = await command('POST', '/bookings', { quoteId: quote.result!.id }, tester.token);
    expect(booking.status).toBe('SUCCESS');
    const bookingId = booking.result!.id;
    expect(await command('POST', `/bookings/${bookingId}/pay`, {}, tester.token)).toMatchObject({
      status: 'ERROR',
      error: 'PaymentOfATestListing',
    });
    expect((await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, testHost.token)).status).toBe(
      'SUCCESS',
    );

    // Unmarked, the host's listing is everyone's again.
    await command('POST', `/admin/accounts/${testHost.id}/unmark-as-tester`, undefined, admin);
    const everyone = await eventually(
      () => searched(city),
      listings => listings.length === 2,
    );
    expect(everyone).toEqual([test, real].sort());
  });
});
