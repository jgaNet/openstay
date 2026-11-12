import { Application, createApplication } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const ADMIN = 'admin@example.com';
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

const PER_NIGHT = { kind: 'per-guest-night', amount: 300, childrenUnder: 12 };
const PERCENT = { kind: 'percent', percent: 5, capPerGuestNight: 250, childrenUnder: null };

interface Account {
  id: string;
  token: string;
}

interface Entry {
  id: string;
  at: string;
  adminId: string;
  action: string;
  subjectId: string;
  note: string | null;
}

let databaseUrl: string;
const started: Application[] = [];

beforeEach(async () => {
  databaseUrl = await testDatabase();
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
});

async function start(): Promise<Application> {
  const app = await createApplication({ databaseUrl, adminEmails: ADMIN, paymentProviderUrl: undefined });
  await app.start(0);
  started.push(app);
  return app;
}

async function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return fetch(`${app.address}/${app.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

/** A published listing of the host, in `city` and `country`, with the host's tourist tax per guest and night when one is given. */
async function published(
  app: Application,
  owner: Account,
  { city = DESCRIPTION.city, country, touristTax }: { city?: string; country?: string; touristTax?: number } = {},
): Promise<string> {
  const created = await send(
    app,
    'POST',
    '/listings',
    { ...DESCRIPTION, city, ...(country ? { country } : {}) },
    owner.token,
  );
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  if (touristTax !== undefined) {
    expect(
      (await send(app, 'PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: touristTax }, owner.token)).status,
    ).toBe(200);
  }
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** Sets the rule of `city` as the administrator, and expects it to be kept. */
async function setRule(app: Application, admin: Account, city: string, rule: unknown): Promise<Response> {
  return send(app, 'PUT', `/admin/cities/${encodeURIComponent(city)}/tourist-tax`, rule, admin.token);
}

/** The city tourist tax a listing shows (`cityTouristTax`). */
async function cityTaxOf(app: Application, listingId: string): Promise<unknown> {
  const response = await send(app, 'GET', `/listings/${listingId}`);
  expect(response.status).toBe(200);
  return ((await response.json()) as { cityTouristTax: unknown }).cityTouristTax;
}

describe('setting a city tourist tax', () => {
  it('lets an administrator set a per-guest-night rule, which the listings of the city show', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const listingId = await published(app, owner);

    const response = await setRule(app, admin, 'Lisbon', PER_NIGHT);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(PER_NIGHT);
    expect(await cityTaxOf(app, listingId)).toEqual(PER_NIGHT);
  });

  it('shows a percent rule with its cap, and null for a rule that exempts nobody', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const listingId = await published(app, owner);

    expect((await setRule(app, admin, 'Lisbon', PERCENT)).status).toBe(200);

    expect(await cityTaxOf(app, listingId)).toEqual(PERCENT);
  });

  it('keeps no age when childrenUnder is left out, which is no exemption', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const listingId = await published(app, owner);

    const response = await setRule(app, admin, 'Lisbon', { kind: 'per-guest-night', amount: 0 });

    expect(await response.json()).toEqual({ kind: 'per-guest-night', amount: 0, childrenUnder: null });
    expect(await cityTaxOf(app, listingId)).toEqual({ kind: 'per-guest-night', amount: 0, childrenUnder: null });
  });

  it('shows null for a city no administrator set a rule for', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const listingId = await published(app, owner, { city: 'Porto' });

    expect(await cityTaxOf(app, listingId)).toBeNull();
  });

  it('names a city whatever its case, so every spelling sets, replaces and reads the same rule', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const listingId = await published(app, owner, { city: 'SAINT MALO' });

    expect((await setRule(app, admin, 'Saint Malo', PER_NIGHT)).status).toBe(200);
    expect(await cityTaxOf(app, listingId)).toEqual(PER_NIGHT);

    expect((await setRule(app, admin, 'saint malo', PERCENT)).status).toBe(200);
    expect(await cityTaxOf(app, listingId)).toEqual(PERCENT);

    const other = await published(app, owner, { city: 'Saint Malo' });
    expect(await cityTaxOf(app, other)).toEqual(PERCENT);
  });

  it('replaces the rule of a city when it is set again', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const listingId = await published(app, owner);

    await setRule(app, admin, 'Lisbon', PERCENT);
    await setRule(app, admin, 'Lisbon', PER_NIGHT);

    expect(await cityTaxOf(app, listingId)).toEqual(PER_NIGHT);
  });

  it('applies to the listings of the city whatever their country, and leaves the host figure on each listing', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const france = await published(app, owner, { country: 'FR', touristTax: 900 });
    const portugal = await published(app, owner, { country: 'PT', touristTax: 900 });
    const elsewhere = await published(app, owner, { city: 'Porto', touristTax: 900 });

    await setRule(app, admin, 'Lisbon', PER_NIGHT);

    expect(await cityTaxOf(app, france)).toEqual(PER_NIGHT);
    expect(await cityTaxOf(app, portugal)).toEqual(PER_NIGHT);
    expect(await cityTaxOf(app, elsewhere)).toBeNull();
    const listing = (await (await send(app, 'GET', `/listings/${france}`)).json()) as { touristTax: number };
    expect(listing.touristTax).toBe(900);
  });

  it('is answered 401 to someone signed out and 403 to anyone who is not an administrator, and sets nothing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const listingId = await published(app, owner);

    const signedOut = await send(app, 'PUT', '/admin/cities/Lisbon/tourist-tax', PER_NIGHT);
    expect(signedOut.status).toBe(401);
    const host = await send(app, 'PUT', '/admin/cities/Lisbon/tourist-tax', PER_NIGHT, owner.token);
    expect(host.status).toBe(403);

    expect(await cityTaxOf(app, listingId)).toBeNull();
  });

  it.each([
    ['an unknown kind', { kind: 'flat', amount: 300 }],
    ['an amount that is negative', { kind: 'per-guest-night', amount: -300 }],
    ['a percent of 11', { kind: 'percent', percent: 11, capPerGuestNight: 250 }],
    ['a percent of 0', { kind: 'percent', percent: 0, capPerGuestNight: 250 }],
    ['a percent without a cap', { kind: 'percent', percent: 5 }],
    ['an age of 19', { kind: 'per-guest-night', amount: 300, childrenUnder: 19 }],
    ['an age of 0', { kind: 'per-guest-night', amount: 300, childrenUnder: 0 }],
    ['a per-guest-night rule with a percent', { kind: 'per-guest-night', amount: 300, percent: 5 }],
  ])('refuses %s (422), and keeps the rule the city had', async (_, rule) => {
    const app = await start();
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const listingId = await published(app, owner);
    await setRule(app, admin, 'Lisbon', PER_NIGHT);

    expect((await setRule(app, admin, 'Lisbon', rule)).status).toBe(422);

    expect(await cityTaxOf(app, listingId)).toEqual(PER_NIGHT);
  });

  it('refuses a city that is empty (422)', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['traveller']);

    expect((await setRule(app, admin, '   ', PER_NIGHT)).status).toBe(422);
  });

  it('is in the audit log, one entry per rule set, oldest first, under the city in lower case', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['traveller']);

    await setRule(app, admin, 'Saint Malo', PER_NIGHT);
    await setRule(app, admin, 'SAINT MALO', PERCENT);
    expect((await setRule(app, admin, 'Saint Malo', { kind: 'flat', amount: 1 })).status).toBe(422);

    const response = await send(
      app,
      'GET',
      `/admin/audit?subjectId=${encodeURIComponent('saint malo')}`,
      undefined,
      admin.token,
    );
    expect(response.status).toBe(200);
    const entries = (await response.json()) as Entry[];
    expect(entries.map(entry => [entry.action, entry.subjectId, entry.note, entry.adminId])).toEqual([
      ['city-tourist-tax-set', 'saint malo', null, admin.id],
      ['city-tourist-tax-set', 'saint malo', null, admin.id],
    ]);
  });
});
