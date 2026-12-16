import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * A demo host, over HTTP: an administrator marks a host's account as a demo account (POST /admin/accounts/{id}/mark-as-demo), and
 * every listing of the host — those it has and those it makes afterwards — is an example. Listings shows it as one on its page, asking
 * Accounts through its port; Booking hears of the mark through Accounts' word, found by the id Accounts answered: a search leaves the
 * listing out, and finds it, marked `example: true`, only when it asks `example=only`; the price of a stay is still read, and a quote,
 * a hold and a booking are refused by the name `ExampleListing`. Unmarked, the listings are found and quoted again.
 */
const ADMIN = 'demo-admin@example.com';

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
  title: 'A place that shows Akoste',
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

const searched = async (city: string, query = '') =>
  (await (await request('GET', `/listings?city=${city}${query}`)).json()) as { id: string; example: boolean }[];
const ids = (listings: { id: string; example: boolean }[]) => listings.map(each => [each.id, each.example]).sort();
const page = async (listingId: string) =>
  (await (await request('GET', `/listings/${listingId}`)).json()) as { id: string; hostId: string; example: boolean };

describe('POST /admin/accounts/{id}/mark-as-demo and /unmark-as-demo', () => {
  it('marks a host for an administrator, shows it marked, refuses a repeat and a traveller by name, and removes the mark', async () => {
    const host = await account('demo-host-1@example.com', ['host']);
    const traveller = await account('demo-traveller-1@example.com', ['traveller']);

    expect(await command('POST', `/admin/accounts/${host.id}/mark-as-demo`, undefined, admin)).toMatchObject({
      status: 'SUCCESS',
      result: { id: host.id, demo: true },
    });
    expect(await (await request('GET', `/admin/accounts/${host.id}`, undefined, admin)).json()).toMatchObject({
      id: host.id,
      demo: true,
    });
    expect(await command('POST', `/admin/accounts/${host.id}/mark-as-demo`, undefined, admin)).toMatchObject({
      status: 'ERROR',
      error: 'AccountIsDemo',
    });
    expect(await command('POST', `/admin/accounts/${traveller.id}/mark-as-demo`, undefined, admin)).toMatchObject({
      status: 'ERROR',
      error: 'NotAHost',
    });

    expect(await command('POST', `/admin/accounts/${host.id}/unmark-as-demo`, undefined, admin)).toMatchObject({
      status: 'SUCCESS',
      result: { id: host.id, demo: false },
    });
    expect(await command('POST', `/admin/accounts/${host.id}/unmark-as-demo`, undefined, admin)).toMatchObject({
      status: 'ERROR',
      error: 'AccountNotDemo',
    });
  });

  it('answers 403 to anyone but an administrator, 401 to nobody signed in, and 404 for an account that does not exist', async () => {
    const host = await account('demo-host-2@example.com', ['host']);
    expect((await request('POST', `/admin/accounts/${host.id}/mark-as-demo`, undefined, host.token)).status).toBe(403);
    expect((await request('POST', `/admin/accounts/${host.id}/unmark-as-demo`, undefined, host.token)).status).toBe(
      403,
    );
    expect((await request('POST', `/admin/accounts/${host.id}/mark-as-demo`)).status).toBe(401);
    expect((await request('POST', '/admin/accounts/no-such-account/mark-as-demo', undefined, admin)).status).toBe(404);
  });
});

describe('Accounts → Booking', () => {
  it("finds a demo host's listings only when asked, marked as examples, and refuses to quote, hold or book them, by the id Accounts answered", async () => {
    const host = await account('demo-rel-host@example.com', ['host']);
    const other = await account('demo-rel-other@example.com', ['host']);
    const traveller = await account('demo-rel-traveller@example.com', ['traveller']);
    const city = `Demo-${Date.now()}`;
    const before = await publishedListing(host.token, city);
    const normal = await publishedListing(other.token, city);
    const stay = { checkIn: '2027-06-02', checkOut: '2027-06-04', guests: 2 };

    // A quote given before the mark: the booking made from it afterwards is refused all the same.
    const earlier = await command('POST', '/quotes', { listingId: before, ...stay }, traveller.token);
    expect(earlier.status).toBe('SUCCESS');

    expect((await command('POST', `/admin/accounts/${host.id}/mark-as-demo`, undefined, admin)).status).toBe('SUCCESS');
    // A listing the demo host makes afterwards is an example too, with no step of its own.
    const after = await publishedListing(host.token, city);

    const examples = await eventually(
      () => searched(city, '&example=only'),
      listings => listings.length === 2,
    );
    expect(ids(examples)).toEqual(
      [
        [before, true],
        [after, true],
      ].sort(),
    );
    expect(ids(await searched(city))).toEqual([[normal, false]]);
    expect((await request('GET', `/listings?city=${city}&example=yes`)).status).toBe(400);

    for (const listingId of [before, after]) {
      expect(await command('POST', '/quotes', { listingId, ...stay }, traveller.token)).toMatchObject({
        status: 'ERROR',
        error: 'ExampleListing',
      });
      expect(await command('POST', '/holds', { listingId, ...stay }, traveller.token)).toMatchObject({
        status: 'ERROR',
        error: 'ExampleListing',
      });
      const price = await request(
        'GET',
        `/listings/${listingId}/price?checkIn=${stay.checkIn}&checkOut=${stay.checkOut}&guests=2`,
      );
      expect(price.status).toBe(200);
    }
    expect(await command('POST', '/bookings', { quoteId: earlier.result!.id }, traveller.token)).toMatchObject({
      status: 'ERROR',
      error: 'ExampleListing',
    });

    expect((await command('POST', `/admin/accounts/${host.id}/unmark-as-demo`, undefined, admin)).status).toBe(
      'SUCCESS',
    );
    const unmarked = await eventually(
      () => searched(city),
      listings => listings.length === 3,
    );
    expect(ids(unmarked)).toEqual(
      [
        [before, false],
        [after, false],
        [normal, false],
      ].sort(),
    );
    expect(await searched(city, '&example=only')).toEqual([]);
    expect((await command('POST', '/quotes', { listingId: before, ...stay }, traveller.token)).status).toBe('SUCCESS');
  });
});

describe('Accounts → Listings', () => {
  it("shows a demo host's listing as an example on its page, the host found by the id Accounts answered", async () => {
    const host = await account('demo-rel-host-l@example.com', ['host']);
    const listingId = await publishedListing(host.token, `Demo-page-${Date.now()}`);
    expect(await page(listingId)).toMatchObject({ id: listingId, hostId: host.id, example: false });

    expect((await command('POST', `/admin/accounts/${host.id}/mark-as-demo`, undefined, admin)).status).toBe('SUCCESS');
    expect(await page(listingId)).toMatchObject({ id: listingId, hostId: host.id, example: true });

    await command('POST', `/admin/accounts/${host.id}/unmark-as-demo`, undefined, admin);
    expect((await page(listingId)).example).toBe(false);
  });
});
