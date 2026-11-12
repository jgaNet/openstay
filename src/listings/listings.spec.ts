import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};
/** The stay limits a listing has until its host sets them. */
const DEFAULT_STAY = { minNights: 1, maxNights: 365 };
/** The tourist tax a listing has until its host declares one. */
const DEFAULT_TAX = { touristTax: 0 };
/** The discounts a listing has until its host declares them: none. */
const DEFAULT_DISCOUNTS = { discounts: { weeklyPercent: 0, monthlyPercent: 0 }, extraGuests: null, lastMinute: null };
/** The booking mode a listing has until its host sets one: it books at once. */
const DEFAULT_MODE = { bookingMode: 'instant' };
/** The booking window a listing has until its host sets one: no notice, and up to a year ahead. */
const DEFAULT_WINDOW = { bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 } };
/** The days a listing takes stays on until its host sets them: every day, for a check-in and for a check-out. */
const EVERY_DAY = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const DEFAULT_ARRIVAL = { arrivalDays: { checkInDays: EVERY_DAY, checkOutDays: EVERY_DAY } };
/** What a listing reads until its host declares it: no amenities, the default house rules, no location, and no organisation. */
const DEFAULT_RULES = {
  amenities: [],
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  location: null,
  organisationId: null,
};

/** What a listing reads until an administrator verifies it: not verified, and no time of verification. */
const NOT_VERIFIED = { verified: false, verifiedAt: null };

interface Listing {
  id: string;
  hostId: string;
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
  status: string;
  minNights: number;
  maxNights: number;
  touristTax: number;
  bookingMode: string;
}

interface Account {
  id: string;
  token: string;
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

async function start(url = databaseUrl): Promise<Application> {
  const app = await createApplication({ databaseUrl: url });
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
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/** Signs an account up with these roles and in, and answers its id and token. */
async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);
const traveller = (app: Application, email = 'traveller@example.com') => account(app, email, ['traveller']);

async function createListing(app: Application, owner: Account, body: unknown = DESCRIPTION): Promise<string> {
  const response = await send(app, 'POST', '/listings', body, owner.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** Makes a listing in the given status by the steps a host takes to reach it. */
async function listingIn(app: Application, owner: Account, status: string): Promise<string> {
  const id = await createListing(app, owner);
  const steps: Record<string, string[]> = {
    draft: [],
    published: ['publish'],
    suspended: ['publish', 'suspend'],
    archived: ['archive'],
  };
  for (const step of steps[status]) {
    const response = await send(app, 'POST', `/listings/${id}/${step}`, undefined, owner.token);
    expect(response.status).toBe(200);
  }
  return id;
}

async function readAs(app: Application, id: string, viewer?: Account): Promise<Response> {
  return send(app, 'GET', `/listings/${id}`, undefined, viewer?.token);
}

async function statusOf(app: Application, id: string, owner: Account): Promise<string> {
  const response = await readAs(app, id, owner);
  return ((await response.json()) as Listing).status;
}

describe('creating a listing', () => {
  it('creates a draft for a host, which answers its id and what the host described', async () => {
    const app = await start();
    const owner = await host(app);
    const response = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };

    const read = await readAs(app, id, owner);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({
      id,
      hostId: owner.id,
      country: 'FR',
      currency: 'EUR',
      description: '',
      defaultLanguage: 'en',
      language: 'en',
      ...DESCRIPTION,
      ...DEFAULT_STAY,
      ...DEFAULT_TAX,
      ...DEFAULT_DISCOUNTS,
      ...DEFAULT_MODE,
      ...DEFAULT_RULES,
      ...DEFAULT_WINDOW,
      ...DEFAULT_ARRIVAL,
      ...NOT_VERIFIED,
      rating: null,
      status: 'draft',
      suspendedBy: null,
      trader: null,
      registrationNumber: null,
      cityTouristTax: null,
    });
  });

  it('refuses a traveller, who is not a host', async () => {
    const app = await start();
    const guest = await traveller(app);
    const response = await send(app, 'POST', '/listings', DESCRIPTION, guest.token);
    expect(response.status).toBe(403);
  });

  it('answers 401 without a token, before looking at the body', async () => {
    const app = await start();
    const response = await send(app, 'POST', '/listings', { title: '' });
    expect(response.status).toBe(401);
  });

  it.each(['', '   ', 'x'.repeat(101), `  ${'x'.repeat(101)}  `])('refuses the title %j', async title => {
    const app = await start();
    const owner = await host(app);
    const response = await send(app, 'POST', '/listings', { ...DESCRIPTION, title }, owner.token);
    expect(response.status).toBe(422);
  });

  it('accepts a title of 100 characters, and trims the spaces around it', async () => {
    const app = await start();
    const owner = await host(app);
    const title = 'x'.repeat(100);
    const response = await send(app, 'POST', '/listings', { ...DESCRIPTION, title: `  ${title}  ` }, owner.token);
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };
    expect(((await (await readAs(app, id, owner)).json()) as Listing).title).toBe(title);
  });

  it.each(['', '  '])('refuses the city %j, which is blank', async city => {
    const app = await start();
    const owner = await host(app);
    const response = await send(app, 'POST', '/listings', { ...DESCRIPTION, city }, owner.token);
    expect(response.status).toBe(422);
  });

  it.each([0, 17, -1])('refuses the capacity %i, outside 1 to 16', async capacity => {
    const app = await start();
    const owner = await host(app);
    const response = await send(app, 'POST', '/listings', { ...DESCRIPTION, capacity }, owner.token);
    expect(response.status).toBe(422);
  });

  it('accepts the capacity bounds, 1 and 16', async () => {
    const app = await start();
    const owner = await host(app);
    for (const capacity of [1, 16]) {
      const response = await send(app, 'POST', '/listings', { ...DESCRIPTION, capacity }, owner.token);
      expect(response.status).toBe(201);
    }
  });

  it('refuses a nightly price under 100 cents and accepts 100 cents', async () => {
    const app = await start();
    const owner = await host(app);
    const low = await send(app, 'POST', '/listings', { ...DESCRIPTION, nightlyPrice: 99 }, owner.token);
    expect(low.status).toBe(422);
    const exact = await send(app, 'POST', '/listings', { ...DESCRIPTION, nightlyPrice: 100 }, owner.token);
    expect(exact.status).toBe(201);
  });

  it('refuses a negative cleaning fee and accepts a fee of 0', async () => {
    const app = await start();
    const owner = await host(app);
    const negative = await send(app, 'POST', '/listings', { ...DESCRIPTION, cleaningFee: -1 }, owner.token);
    expect(negative.status).toBe(422);
    const free = await send(app, 'POST', '/listings', { ...DESCRIPTION, cleaningFee: 0 }, owner.token);
    expect(free.status).toBe(201);
  });

  it('accepts each of the three cancellation policies and refuses another', async () => {
    const app = await start();
    const owner = await host(app);
    for (const cancellationPolicy of ['flexible', 'moderate', 'strict']) {
      const response = await send(app, 'POST', '/listings', { ...DESCRIPTION, cancellationPolicy }, owner.token);
      expect(response.status).toBe(201);
    }
    const other = await send(app, 'POST', '/listings', { ...DESCRIPTION, cancellationPolicy: 'lenient' }, owner.token);
    expect(other.status).toBe(422);
  });

  it('answers 400 for a body missing a field, or a field of the wrong type', async () => {
    const app = await start();
    const owner = await host(app);
    const missingTitle: Partial<typeof DESCRIPTION> = { ...DESCRIPTION };
    delete missingTitle.title;
    const missing = await send(app, 'POST', '/listings', missingTitle, owner.token);
    expect(missing.status).toBe(400);
    const notInteger = await send(app, 'POST', '/listings', { ...DESCRIPTION, capacity: 2.5 }, owner.token);
    expect(notInteger.status).toBe(400);
    const notNumber = await send(app, 'POST', '/listings', { ...DESCRIPTION, nightlyPrice: '12000' }, owner.token);
    expect(notNumber.status).toBe(400);
  });
});

describe('changing a listing', () => {
  it.each(['draft', 'published', 'suspended'])(
    'replaces every field of a %s listing, keeping its status',
    async status => {
      const app = await start();
      const owner = await host(app);
      const id = await listingIn(app, owner, status);
      const replacement = {
        title: 'Garden studio',
        city: 'Porto',
        capacity: 4,
        nightlyPrice: 8000,
        cleaningFee: 0,
        cancellationPolicy: 'strict',
      };
      const response = await send(app, 'PUT', `/listings/${id}`, replacement, owner.token);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        id,
        hostId: owner.id,
        country: 'FR',
        currency: 'EUR',
        description: '',
        defaultLanguage: 'en',
        ...replacement,
        ...DEFAULT_STAY,
        ...DEFAULT_TAX,
        ...DEFAULT_DISCOUNTS,
        ...DEFAULT_MODE,
        ...DEFAULT_RULES,
        ...DEFAULT_WINDOW,
        ...DEFAULT_ARRIVAL,
        ...NOT_VERIFIED,
        ...NOT_VERIFIED,
        status,
        suspendedBy: status === 'suspended' ? 'host' : null,
      });
    },
  );

  it('refuses a change to an archived listing, which stays as it was', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await listingIn(app, owner, 'archived');
    const response = await send(app, 'PUT', `/listings/${id}`, { ...DESCRIPTION, title: 'Changed' }, owner.token);
    expect(response.status).toBe(409);
    expect(((await (await readAs(app, id, owner)).json()) as Listing).title).toBe(DESCRIPTION.title);
  });

  it('refuses an invalid replacement and keeps the listing as it was', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await listingIn(app, owner, 'published');
    const response = await send(app, 'PUT', `/listings/${id}`, { ...DESCRIPTION, nightlyPrice: 50 }, owner.token);
    expect(response.status).toBe(422);
    expect(((await (await readAs(app, id, owner)).json()) as Listing).nightlyPrice).toBe(DESCRIPTION.nightlyPrice);
  });

  it('refuses a published listing changed by another host with 403', async () => {
    const app = await start();
    const owner = await host(app);
    const other = await host(app, 'other@example.com');
    const id = await listingIn(app, owner, 'published');
    const response = await send(app, 'PUT', `/listings/${id}`, DESCRIPTION, other.token);
    expect(response.status).toBe(403);
  });

  it('refuses a draft changed by another host as if it did not exist', async () => {
    const app = await start();
    const owner = await host(app);
    const other = await host(app, 'other@example.com');
    const id = await listingIn(app, owner, 'draft');
    const response = await send(app, 'PUT', `/listings/${id}`, DESCRIPTION, other.token);
    expect(response.status).toBe(404);
  });

  it('refuses a change from a traveller with 403', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await listingIn(app, owner, 'published');
    const response = await send(app, 'PUT', `/listings/${id}`, DESCRIPTION, guest.token);
    expect(response.status).toBe(403);
  });

  it('answers 401 without a token', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await listingIn(app, owner, 'draft');
    const response = await send(app, 'PUT', `/listings/${id}`, DESCRIPTION);
    expect(response.status).toBe(401);
  });
});

describe('publishing, suspending and archiving', () => {
  it('publishes a draft, and publishes a suspended listing again', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await listingIn(app, owner, 'draft');
    const published = await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token);
    expect(published.status).toBe(200);
    expect(((await published.json()) as Listing).status).toBe('published');

    await send(app, 'POST', `/listings/${id}/suspend`, undefined, owner.token);
    const again = await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token);
    expect(again.status).toBe(200);
    expect(((await again.json()) as Listing).status).toBe('published');
  });

  it('suspends a published listing', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await listingIn(app, owner, 'published');
    const response = await send(app, 'POST', `/listings/${id}/suspend`, undefined, owner.token);
    expect(response.status).toBe(200);
    expect(((await response.json()) as Listing).status).toBe('suspended');
  });

  it.each([
    ['publish', 'published'],
    ['suspend', 'draft'],
    ['suspend', 'suspended'],
    ['publish', 'archived'],
    ['suspend', 'archived'],
  ])('refuses to %s a listing that is %s', async (step, status) => {
    const app = await start();
    const owner = await host(app);
    const id = await listingIn(app, owner, status);
    const response = await send(app, 'POST', `/listings/${id}/${step}`, undefined, owner.token);
    expect(response.status).toBe(409);
    expect(await statusOf(app, id, owner)).toBe(status);
  });

  it.each(['draft', 'published', 'suspended'])('archives a %s listing', async status => {
    const app = await start();
    const owner = await host(app);
    const id = await listingIn(app, owner, status);
    const response = await send(app, 'POST', `/listings/${id}/archive`, undefined, owner.token);
    expect(response.status).toBe(200);
    expect(((await response.json()) as Listing).status).toBe('archived');
  });

  it('refuses to archive an archived listing, and every change to it after archiving', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await listingIn(app, owner, 'archived');
    const archive = await send(app, 'POST', `/listings/${id}/archive`, undefined, owner.token);
    expect(archive.status).toBe(409);
    const publish = await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token);
    expect(publish.status).toBe(409);
    expect(await statusOf(app, id, owner)).toBe('archived');
  });

  it('refuses a step by another host, or by a traveller, on a listing they can see', async () => {
    const app = await start();
    const owner = await host(app);
    const other = await host(app, 'other@example.com');
    const guest = await traveller(app);
    const id = await listingIn(app, owner, 'published');
    for (const step of ['suspend', 'archive']) {
      expect((await send(app, 'POST', `/listings/${id}/${step}`, undefined, other.token)).status).toBe(403);
      expect((await send(app, 'POST', `/listings/${id}/${step}`, undefined, guest.token)).status).toBe(403);
    }
    expect(await statusOf(app, id, owner)).toBe('published');
  });

  it('refuses a step by another host on a draft as if it did not exist', async () => {
    const app = await start();
    const owner = await host(app);
    const other = await host(app, 'other@example.com');
    const id = await listingIn(app, owner, 'draft');
    const response = await send(app, 'POST', `/listings/${id}/publish`, undefined, other.token);
    expect(response.status).toBe(404);
  });

  it('answers 401 for a step without a token', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await listingIn(app, owner, 'draft');
    const response = await send(app, 'POST', `/listings/${id}/publish`);
    expect(response.status).toBe(401);
  });
});

describe('who sees a listing', () => {
  it('lets anyone, signed in or not, see a published listing', async () => {
    const app = await start();
    const owner = await host(app);
    const other = await host(app, 'other@example.com');
    const guest = await traveller(app);
    const id = await listingIn(app, owner, 'published');
    expect((await readAs(app, id)).status).toBe(200);
    expect((await readAs(app, id, other)).status).toBe(200);
    expect((await readAs(app, id, guest)).status).toBe(200);
  });

  it('lets a visitor who is not signed in see a published listing despite a token that proves nothing', async () => {
    const app = await start();
    const owner = await host(app);
    const published = await listingIn(app, owner, 'published');
    const draft = await listingIn(app, owner, 'draft');
    const response = await send(app, 'GET', `/listings/${published}`, undefined, 'made-up-token');
    expect(response.status).toBe(200);
    const hidden = await send(app, 'GET', `/listings/${draft}`, undefined, 'made-up-token');
    expect(hidden.status).toBe(404);
  });

  it.each(['draft', 'suspended', 'archived'])('hides a %s listing from anyone but its host', async status => {
    const app = await start();
    const owner = await host(app);
    const other = await host(app, 'other@example.com');
    const guest = await traveller(app);
    const id = await listingIn(app, owner, status);
    expect((await readAs(app, id)).status).toBe(404);
    expect((await readAs(app, id, other)).status).toBe(404);
    expect((await readAs(app, id, guest)).status).toBe(404);
  });

  it.each(['draft', 'published', 'suspended', 'archived'])('shows a %s listing to its host', async status => {
    const app = await start();
    const owner = await host(app);
    const id = await listingIn(app, owner, status);
    const response = await readAs(app, id, owner);
    expect(response.status).toBe(200);
    expect(((await response.json()) as Listing).status).toBe(status);
  });

  it('answers 404 for a listing that does not exist', async () => {
    const app = await start();
    const response = await readAs(app, '00000000-0000-0000-0000-000000000000');
    expect(response.status).toBe(404);
  });
});

describe("the host's listings", () => {
  it('lists the host’s own listings in every status, the most recently created first', async () => {
    const app = await start();
    const owner = await host(app);
    const other = await host(app, 'other@example.com');
    const draft = await listingIn(app, owner, 'draft');
    const published = await listingIn(app, owner, 'published');
    const suspended = await listingIn(app, owner, 'suspended');
    const archived = await listingIn(app, owner, 'archived');
    await listingIn(app, other, 'published');

    const response = await send(app, 'GET', '/listings/mine', undefined, owner.token);
    expect(response.status).toBe(200);
    const listed = (await response.json()) as Listing[];
    expect(listed.map(listing => listing.id)).toEqual([archived, suspended, published, draft]);
    expect(listed.map(listing => listing.status)).toEqual(['archived', 'suspended', 'published', 'draft']);
    expect(listed.every(listing => listing.hostId === owner.id)).toBe(true);
  });

  it('answers an empty list to a host with no listings', async () => {
    const app = await start();
    const owner = await host(app);
    const response = await send(app, 'GET', '/listings/mine', undefined, owner.token);
    expect(await response.json()).toEqual([]);
  });

  it('refuses a traveller, who is not a host, with 403', async () => {
    const app = await start();
    const guest = await traveller(app);
    const response = await send(app, 'GET', '/listings/mine', undefined, guest.token);
    expect(response.status).toBe(403);
  });

  it('answers 401 without a token', async () => {
    const app = await start();
    const response = await send(app, 'GET', '/listings/mine');
    expect(response.status).toBe(401);
  });
});

describe('what the application keeps', () => {
  it('finds every listing and its status after a restart on the same file', async () => {
    const first = await start(databaseUrl);
    const owner = await host(first);
    const id = await listingIn(first, owner, 'suspended');
    await first.stop();
    started.splice(started.indexOf(first), 1);

    const second = await start(databaseUrl);
    const response = await readAs(second, id, owner);
    expect(await response.json()).toEqual({
      id,
      hostId: owner.id,
      country: 'FR',
      currency: 'EUR',
      description: '',
      defaultLanguage: 'en',
      language: 'en',
      ...DESCRIPTION,
      ...DEFAULT_STAY,
      ...DEFAULT_TAX,
      ...DEFAULT_DISCOUNTS,
      ...DEFAULT_MODE,
      ...DEFAULT_RULES,
      ...DEFAULT_WINDOW,
      ...DEFAULT_ARRIVAL,
      ...NOT_VERIFIED,
      rating: null,
      status: 'suspended',
      suspendedBy: 'host',
      trader: null,
      registrationNumber: null,
      cityTouristTax: null,
    });
  });
});
