import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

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
const LISBON = { latitude: 38.7223, longitude: -9.1393 };
const PORTO = { latitude: 41.1579, longitude: -8.6291 };

interface Account {
  id: string;
  email: string;
  token: string;
}

interface Listing {
  id: string;
  city: string;
  title: string;
  status: string;
  verified: boolean;
  verifiedAt: string | null;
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

/** Verifies a listing as the administrator, checked to be verified; answers the listing as the verification answers it. */
async function verify(app: Application, admin: Account, id: string, note = NOTE): Promise<Listing> {
  const response = await send(app, 'POST', `/admin/listings/${id}/verify`, { note }, admin.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Listing;
}

async function auditOf(app: Application, admin: Account, id: string): Promise<Entry[]> {
  const response = await send(app, 'GET', `/admin/audit?subjectId=${id}`, undefined, admin.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Entry[];
}

async function searchIds(app: Application, city = 'Lisbon'): Promise<string[]> {
  const response = await send(app, 'GET', `/listings?city=${encodeURIComponent(city)}`);
  expect(response.status).toBe(200);
  return ((await response.json()) as { id: string }[]).map(listing => listing.id);
}

async function searchedListing(app: Application, id: string, city = 'Lisbon'): Promise<Listing> {
  const response = await send(app, 'GET', `/listings?city=${encodeURIComponent(city)}`);
  const found = ((await response.json()) as Listing[]).find(listing => listing.id === id);
  expect(found).toBeDefined();
  return found!;
}

describe('verifying a listing', () => {
  it('is verified by an administrator, and reads verified with the time it was verified, on its page, in search and in the host list', async () => {
    const app = await start();
    const owner = await host(app);
    const admin = await administrator(app);
    const id = await published(app, owner);

    const verified = await verify(app, admin, id);
    expect(verified.verified).toBe(true);
    expect(verified.verifiedAt).not.toBeNull();
    expect(new Date(verified.verifiedAt!).toISOString()).toBe(verified.verifiedAt);

    const page = await read(app, id);
    expect(page.verified).toBe(true);
    expect(page.verifiedAt).toBe(verified.verifiedAt);

    const found = await searchedListing(app, id);
    expect(found.verified).toBe(true);
    expect(found.verifiedAt).toBe(verified.verifiedAt);

    const mine = (await (await send(app, 'GET', '/listings/mine', undefined, owner.token)).json()) as Listing[];
    expect(mine.find(listing => listing.id === id)).toMatchObject({ verified: true, verifiedAt: verified.verifiedAt });
  });

  it('reads verified false and verifiedAt null until it is verified, on its page, in search and in the host list', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    expect(await read(app, id)).toMatchObject({ verified: false, verifiedAt: null });
    expect(await searchedListing(app, id)).toMatchObject({ verified: false, verifiedAt: null });
    const mine = (await (await send(app, 'GET', '/listings/mine', undefined, owner.token)).json()) as Listing[];
    expect(mine.find(listing => listing.id === id)).toMatchObject({ verified: false, verifiedAt: null });
  });

  it('verifies a draft listing too, which is not published', async () => {
    const app = await start();
    const owner = await host(app);
    const admin = await administrator(app);
    const id = await draft(app, owner);

    expect(await verify(app, admin, id)).toMatchObject({ verified: true, status: 'draft' });
  });

  it('is refused for anyone who is not an administrator: signed out with 401, any other account with 403, and nothing is verified', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    expect((await send(app, 'POST', `/admin/listings/${id}/verify`, { note: NOTE })).status).toBe(401);
    expect((await send(app, 'POST', `/admin/listings/${id}/verify`, { note: NOTE }, owner.token)).status).toBe(403);
    expect(await read(app, id)).toMatchObject({ verified: false, verifiedAt: null });
  });

  it('refuses a note of nothing or of more than 500 characters with 400, and verifies nothing', async () => {
    const app = await start();
    const owner = await host(app);
    const admin = await administrator(app);
    const id = await published(app, owner);

    expect((await send(app, 'POST', `/admin/listings/${id}/verify`, { note: '' }, admin.token)).status).toBe(400);
    expect(
      (await send(app, 'POST', `/admin/listings/${id}/verify`, { note: 'a'.repeat(501) }, admin.token)).status,
    ).toBe(400);
    expect((await send(app, 'POST', `/admin/listings/${id}/verify`, {}, admin.token)).status).toBe(400);
    expect(await read(app, id)).toMatchObject({ verified: false });
    expect(await auditOf(app, admin, id)).toEqual([]);
  });

  it('accepts a note of exactly 500 characters', async () => {
    const app = await start();
    const owner = await host(app);
    const admin = await administrator(app);
    const id = await published(app, owner);

    expect(await verify(app, admin, id, 'a'.repeat(500))).toMatchObject({ verified: true });
  });

  it('refuses a listing that does not exist with 404', async () => {
    const app = await start();
    const admin = await administrator(app);

    const response = await send(
      app,
      'POST',
      '/admin/listings/00000000-0000-0000-0000-000000000000/verify',
      { note: NOTE },
      admin.token,
    );
    expect(response.status).toBe(404);
  });

  it('refuses an archived listing with 409, and a listing verified already with 409, which keeps the time it was first verified', async () => {
    const app = await start();
    const owner = await host(app);
    const admin = await administrator(app);
    const archived = await published(app, owner);
    expect((await send(app, 'POST', `/listings/${archived}/archive`, undefined, owner.token)).status).toBe(200);
    const response = await send(app, 'POST', `/admin/listings/${archived}/verify`, { note: NOTE }, admin.token);
    expect(response.status).toBe(409);
    expect(await read(app, archived, owner.token)).toMatchObject({ verified: false, status: 'archived' });

    const id = await published(app, owner);
    const first = await verify(app, admin, id);
    const again = await send(app, 'POST', `/admin/listings/${id}/verify`, { note: 'checked again' }, admin.token);
    expect(again.status).toBe(409);
    expect(await read(app, id)).toMatchObject({ verified: true, verifiedAt: first.verifiedAt });
  });
});

describe('the audit log of a verification', () => {
  it('writes one entry: listing-verified, about the listing, with its note, its administrator and the time it was verified', async () => {
    const app = await start();
    const owner = await host(app);
    const admin = await administrator(app);
    const id = await published(app, owner);

    const verified = await verify(app, admin, id, 'Met the host at the door.');
    expect(await auditOf(app, admin, id)).toEqual([
      {
        id: expect.any(String),
        at: verified.verifiedAt,
        adminId: admin.id,
        action: 'listing-verified',
        subjectId: id,
        note: 'Met the host at the door.',
      },
    ]);
  });

  it('writes nothing for a refused verification: a request from someone else, or a second verification', async () => {
    const app = await start();
    const owner = await host(app);
    const admin = await administrator(app);
    const id = await published(app, owner);
    await verify(app, admin, id);

    expect((await send(app, 'POST', `/admin/listings/${id}/verify`, { note: NOTE }, owner.token)).status).toBe(403);
    expect((await send(app, 'POST', `/admin/listings/${id}/verify`, { note: NOTE }, admin.token)).status).toBe(409);
    expect(await auditOf(app, admin, id)).toHaveLength(1);
  });
});

describe('a change of address', () => {
  it('undoes a verification when the city changes, at once, and writes no entry for it', async () => {
    const app = await start();
    const owner = await host(app);
    const admin = await administrator(app);
    const id = await published(app, owner);
    await verify(app, admin, id);

    const response = await send(app, 'PUT', `/listings/${id}`, { ...DESCRIPTION, city: 'Porto' }, owner.token);
    expect(response.status).toBe(200);
    expect(await read(app, id)).toMatchObject({ city: 'Porto', verified: false, verifiedAt: null });
    expect(await searchedListing(app, id, 'Porto')).toMatchObject({ verified: false, verifiedAt: null });
    expect(await auditOf(app, admin, id)).toHaveLength(1);
  });

  it('keeps the verification when the city is sent again in another case, and when the title, the price or the status changes', async () => {
    const app = await start();
    const owner = await host(app);
    const admin = await administrator(app);
    const id = await published(app, owner);
    const verified = await verify(app, admin, id);

    const sameCity = await send(app, 'PUT', `/listings/${id}`, { ...DESCRIPTION, city: 'LISBON' }, owner.token);
    expect(sameCity.status).toBe(200);
    expect(await read(app, id)).toMatchObject({ verified: true, verifiedAt: verified.verifiedAt });

    const retitled = await send(
      app,
      'PUT',
      `/listings/${id}`,
      { ...DESCRIPTION, city: 'Lisbon', title: 'Garden flat', nightlyPrice: 15000 },
      owner.token,
    );
    expect(retitled.status).toBe(200);
    expect(await read(app, id)).toMatchObject({
      verified: true,
      verifiedAt: verified.verifiedAt,
      title: 'Garden flat',
    });

    expect((await send(app, 'POST', `/listings/${id}/suspend`, undefined, owner.token)).status).toBe(200);
    expect(await read(app, id, owner.token)).toMatchObject({
      verified: true,
      verifiedAt: verified.verifiedAt,
      status: 'suspended',
    });
  });

  it('undoes a verification when the location changes, and keeps it when the same location is placed again', async () => {
    const app = await start();
    const owner = await host(app);
    const admin = await administrator(app);
    const id = await published(app, owner);
    await send(app, 'PUT', `/listings/${id}/location`, LISBON, owner.token);
    const verified = await verify(app, admin, id);

    expect((await send(app, 'PUT', `/listings/${id}/location`, LISBON, owner.token)).status).toBe(200);
    expect(await read(app, id)).toMatchObject({ verified: true, verifiedAt: verified.verifiedAt });

    expect((await send(app, 'PUT', `/listings/${id}/location`, PORTO, owner.token)).status).toBe(200);
    expect(await read(app, id)).toMatchObject({ verified: false, verifiedAt: null });
  });

  it('undoes a verification of a listing with no location when it is placed for the first time', async () => {
    const app = await start();
    const owner = await host(app);
    const admin = await administrator(app);
    const id = await published(app, owner);
    await verify(app, admin, id);

    expect((await send(app, 'PUT', `/listings/${id}/location`, LISBON, owner.token)).status).toBe(200);
    expect(await read(app, id)).toMatchObject({ verified: false, verifiedAt: null });
  });

  it('is undone by a manager of the listing’s organisation too, who changes the city', async () => {
    const app = await start();
    const owner = await host(app);
    const manager = await account(app, 'manager@example.com', ['traveller']);
    const admin = await administrator(app);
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
    await verify(app, admin, id);

    const response = await send(app, 'PUT', `/listings/${id}`, { ...DESCRIPTION, city: 'Porto' }, manager.token);
    expect(response.status).toBe(200);
    expect(await read(app, id)).toMatchObject({ verified: false, verifiedAt: null });
  });

  it('is verified again after a change of address, with the new time, and the second verification is an entry of its own', async () => {
    const app = await start();
    const owner = await host(app);
    const admin = await administrator(app);
    const id = await published(app, owner);
    const first = await verify(app, admin, id);
    await send(app, 'PUT', `/listings/${id}`, { ...DESCRIPTION, city: 'Porto' }, owner.token);

    const again = await verify(app, admin, id, 'Checked the new address in Porto.');
    expect(again).toMatchObject({ verified: true });
    expect(again.verifiedAt).not.toBe(first.verifiedAt);
    expect(await read(app, id)).toMatchObject({ verified: true, verifiedAt: again.verifiedAt });
    const entries = await auditOf(app, admin, id);
    expect(entries.map(entry => [entry.action, entry.note])).toEqual([
      ['listing-verified', NOTE],
      ['listing-verified', 'Checked the new address in Porto.'],
    ]);
  });
});

describe('what a verification changes', () => {
  it('changes nothing in search: a verified listing is found and ordered as an unverified one is', async () => {
    const app = await start();
    const owner = await host(app);
    const admin = await administrator(app);
    const cheap = await published(app, owner, { ...DESCRIPTION, title: 'Cheap', nightlyPrice: 9000 });
    const dear = await published(app, owner, { ...DESCRIPTION, title: 'Dear', nightlyPrice: 20000 });
    const before = await searchIds(app);
    expect(before).toEqual([cheap, dear]);

    await verify(app, admin, dear);

    expect(await searchIds(app)).toEqual(before);
  });

  it('keeps the verification across a restart on the same database', async () => {
    const app = await start();
    const owner = await host(app);
    const admin = await administrator(app);
    const id = await published(app, owner);
    const verified = await verify(app, admin, id);
    await app.stop();
    started.splice(started.indexOf(app), 1);

    const restarted = await start();
    expect(await read(restarted, id)).toMatchObject({ verified: true, verifiedAt: verified.verifiedAt });
  });
});
