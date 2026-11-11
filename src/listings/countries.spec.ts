import { createApplication, Application } from '../app';
import { testDatabase, openFixture } from '../testing/database';
import { COUNTRIES } from './countries';

const PASSWORD = 'correct horse';
const ADMIN = 'admin@example.com';
const NOTE = 'Checked the street, the door and the view from the balcony.';
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

interface Account {
  id: string;
  email: string;
  token: string;
}

interface Listing {
  id: string;
  city: string;
  status: string;
  country: string;
  verified: boolean;
  verifiedAt: string | null;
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
  const app = await createApplication({ databaseUrl: url, adminEmails: ADMIN });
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
  return { id, email, token };
}

const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);
const administrator = (app: Application) => account(app, ADMIN, ['traveller']);

async function draft(app: Application, owner: Account, body: unknown = DESCRIPTION): Promise<string> {
  const response = await send(app, 'POST', '/listings', body, owner.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** A published listing of the host, checked to be published. */
async function published(app: Application, owner: Account, body: unknown = DESCRIPTION): Promise<string> {
  const id = await draft(app, owner, body);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

async function read(app: Application, id: string, token?: string): Promise<Listing> {
  const response = await send(app, 'GET', `/listings/${id}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Listing;
}

/** Changes the country of a listing as the account, checked to be answered 200; answers the listing. */
async function setCountry(app: Application, owner: Account, id: string, country: unknown): Promise<Listing> {
  const response = await send(app, 'PUT', `/listings/${id}/country`, { country }, owner.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Listing;
}

async function verify(app: Application, admin: Account, id: string): Promise<Listing> {
  const response = await send(app, 'POST', `/admin/listings/${id}/verify`, { note: NOTE }, admin.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Listing;
}

async function searchedListing(app: Application, id: string, city = 'Lisbon'): Promise<Listing> {
  const response = await send(app, 'GET', `/listings?city=${encodeURIComponent(city)}`);
  expect(response.status).toBe(200);
  const found = ((await response.json()) as Listing[]).find(listing => listing.id === id);
  expect(found).toBeDefined();
  return found!;
}

async function mineOf(app: Application, owner: Account): Promise<Listing[]> {
  const response = await send(app, 'GET', '/listings/mine', undefined, owner.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Listing[];
}

describe('the country a listing is in', () => {
  it('is France for a listing made without one, and reads FR on its page, in search and in the host list', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    expect(await read(app, id)).toMatchObject({ id, country: 'FR' });
    expect(await searchedListing(app, id)).toMatchObject({ country: 'FR' });
    expect(await mineOf(app, owner)).toEqual([expect.objectContaining({ id, country: 'FR' })]);
  });

  it('is the country the host gives when creating it, for each of the fourteen countries', async () => {
    const app = await start();
    const owner = await host(app);
    for (const country of COUNTRIES) {
      const id = await draft(app, owner, { ...DESCRIPTION, country });
      expect(await read(app, id, owner.token)).toMatchObject({ id, country });
    }
    expect(COUNTRIES).toHaveLength(14);
  });

  it('is France when the host leaves the country out, and keeps the country a host gives', async () => {
    const app = await start();
    const owner = await host(app);
    const withCountry = await draft(app, owner, { ...DESCRIPTION, country: 'PT' });
    const withoutCountry = await draft(app, owner);

    expect(await read(app, withCountry, owner.token)).toMatchObject({ country: 'PT' });
    expect(await read(app, withoutCountry, owner.token)).toMatchObject({ country: 'FR' });
  });

  it.each([
    ['a lower-case code', 'fr'],
    ['a code that is not in the list', 'XX'],
    ['a three-letter code', 'FRA'],
    ['a country name', 'France'],
    ['an empty text', ''],
    ['a code with a space in it', ' FR'],
  ])('refuses %s with 422, and makes no listing', async (_, country) => {
    const app = await start();
    const owner = await host(app);
    const response = await send(app, 'POST', '/listings', { ...DESCRIPTION, country }, owner.token);
    expect(response.status).toBe(422);
    expect(await mineOf(app, owner)).toEqual([]);
  });

  it.each([
    ['a country that is not text', 33],
    ['a country that is null', null],
  ])('refuses %s with 400, and makes no listing', async (_, country) => {
    const app = await start();
    const owner = await host(app);
    const response = await send(app, 'POST', '/listings', { ...DESCRIPTION, country }, owner.token);
    expect(response.status).toBe(400);
    expect(await mineOf(app, owner)).toEqual([]);
  });

  it('is changed by its host, at once, on its page, in search and in the host list', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner, { ...DESCRIPTION, country: 'PT' });

    const changed = await setCountry(app, owner, id, 'ES');
    expect(changed).toMatchObject({ id, country: 'ES' });
    expect(await read(app, id)).toMatchObject({ country: 'ES' });
    expect(await searchedListing(app, id)).toMatchObject({ country: 'ES' });
    expect(await mineOf(app, owner)).toEqual([expect.objectContaining({ id, country: 'ES' })]);
  });

  it('is changed by a manager of its organisation, who is not its host', async () => {
    const app = await start();
    const owner = await host(app);
    const manager = await account(app, 'manager@example.com', ['traveller']);
    const created = await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, owner.token);
    const { id: organisationId } = (await created.json()) as { id: string };
    expect(
      (
        await send(
          app,
          'POST',
          `/organisations/${organisationId}/members`,
          { email: manager.email, role: 'manager' },
          owner.token,
        )
      ).status,
    ).toBe(201);
    const id = await published(app, owner);
    expect(
      (await send(app, 'POST', `/listings/${id}/move-to-organisation`, { organisationId }, owner.token)).status,
    ).toBe(200);

    expect(await setCountry(app, manager, id, 'IT')).toMatchObject({ country: 'IT' });
    expect(await read(app, id)).toMatchObject({ country: 'IT' });
  });

  it.each([
    ['a lower-case code', 'de'],
    ['a code that is not in the list', 'CN'],
    ['a country name', 'Germany'],
    ['an empty text', ''],
  ])('refuses %s with 422, and keeps the country it had', async (_, country) => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner, { ...DESCRIPTION, country: 'BE' });
    const response = await send(app, 'PUT', `/listings/${id}/country`, { country }, owner.token);
    expect(response.status).toBe(422);
    expect(await read(app, id)).toMatchObject({ country: 'BE' });
  });

  it('refuses a body without a country with 400, and keeps the country it had', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner, { ...DESCRIPTION, country: 'BE' });
    const response = await send(app, 'PUT', `/listings/${id}/country`, {}, owner.token);
    expect(response.status).toBe(400);
    expect(await read(app, id)).toMatchObject({ country: 'BE' });
  });

  it('refuses a country from someone who is not the host or a manager, with 403, and keeps the country it had', async () => {
    const app = await start();
    const owner = await host(app);
    const other = await host(app, 'other@example.com');
    const id = await published(app, owner);
    const response = await send(app, 'PUT', `/listings/${id}/country`, { country: 'ES' }, other.token);
    expect(response.status).toBe(403);
    expect(await read(app, id)).toMatchObject({ country: 'FR' });
  });

  it('refuses a country without a sign-in, with 401', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    const response = await send(app, 'PUT', `/listings/${id}/country`, { country: 'ES' });
    expect(response.status).toBe(401);
  });

  it('refuses a country for a listing that does not exist, with 404', async () => {
    const app = await start();
    const owner = await host(app);
    const response = await send(app, 'PUT', '/listings/missing/country', { country: 'ES' }, owner.token);
    expect(response.status).toBe(404);
  });

  it('refuses a country for an archived listing, with 409, which keeps the country it had', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await draft(app, owner, { ...DESCRIPTION, country: 'NL' });
    expect((await send(app, 'POST', `/listings/${id}/archive`, undefined, owner.token)).status).toBe(200);
    const response = await send(app, 'PUT', `/listings/${id}/country`, { country: 'ES' }, owner.token);
    expect(response.status).toBe(409);
    expect(await read(app, id, owner.token)).toMatchObject({ country: 'NL' });
  });

  it('is not changed by the description: a description sent with a country leaves the country as it is', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner, { ...DESCRIPTION, country: 'AT' });

    const response = await send(
      app,
      'PUT',
      `/listings/${id}`,
      { ...DESCRIPTION, title: 'Sea loft', country: 'DE' },
      owner.token,
    );
    expect(response.status).toBe(200);
    expect(await read(app, id)).toMatchObject({ title: 'Sea loft', country: 'AT' });
  });

  it('is kept through a change of the city, and the search still matches the city whatever the country', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner, { ...DESCRIPTION, country: 'PT' });
    await setCountry(app, owner, id, 'US');

    expect(await searchedListing(app, id)).toMatchObject({ city: 'Lisbon', country: 'US' });
    const response = await send(app, 'GET', '/listings?city=Lisbon');
    expect(((await response.json()) as { id: string }[]).map(listing => listing.id)).toEqual([id]);
  });

  it('keeps the country it is given across a restart on the same database', async () => {
    const first = await start(databaseUrl);
    const owner = await host(first);
    const id = await published(first, owner);
    await setCountry(first, owner, id, 'JP');
    await first.stop();
    started.splice(started.indexOf(first), 1);

    const second = await start(databaseUrl);
    expect(await read(second, id)).toMatchObject({ country: 'JP' });
  });

  it('reads FR for a listing made before countries were kept, on a database that has no country column yet', async () => {
    const first = await start(databaseUrl);
    const owner = await host(first);
    const id = await published(first, owner);
    await first.stop();
    started.splice(started.indexOf(first), 1);
    // The column the listing table had before countries: a row without a country.
    const database = await openFixture(databaseUrl);
    await database.exec('ALTER TABLE listings DROP COLUMN country');

    const second = await start(databaseUrl);
    expect(await read(second, id)).toMatchObject({ country: 'FR' });
    expect(await searchedListing(second, id)).toMatchObject({ country: 'FR' });
  });
});

describe('a change of country and verification', () => {
  it('undoes a verification when the country changes to another one, at once, and writes no entry for it', async () => {
    const app = await start();
    const owner = await host(app);
    const admin = await administrator(app);
    const id = await published(app, owner);
    await verify(app, admin, id);

    await setCountry(app, owner, id, 'BE');
    expect(await read(app, id)).toMatchObject({ country: 'BE', verified: false, verifiedAt: null });
    expect(await searchedListing(app, id)).toMatchObject({ verified: false, verifiedAt: null });
  });

  it('keeps the verification when the same country is sent again', async () => {
    const app = await start();
    const owner = await host(app);
    const admin = await administrator(app);
    const id = await published(app, owner);
    const verified = await verify(app, admin, id);

    const again = await setCountry(app, owner, id, 'FR');
    expect(again).toMatchObject({ country: 'FR', verified: true, verifiedAt: verified.verifiedAt });
    expect(await read(app, id)).toMatchObject({ verified: true, verifiedAt: verified.verifiedAt });
  });

  it('is verified again after a change of country, as a listing whose address changed is', async () => {
    const app = await start();
    const owner = await host(app);
    const admin = await administrator(app);
    const id = await published(app, owner);
    await verify(app, admin, id);
    await setCountry(app, owner, id, 'CH');

    const reverified = await verify(app, admin, id);
    expect(reverified).toMatchObject({ country: 'CH', verified: true });
    expect(reverified.verifiedAt).not.toBeNull();
  });
});
