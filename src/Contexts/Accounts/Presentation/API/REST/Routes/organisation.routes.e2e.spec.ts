import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * Organisations over HTTP, as a host speaks them: the application boots on a free port over a database file of its
 * own. A host creates an organisation and moves a listing into it; a traveller and another host see nothing of it.
 */
describe('the organisations API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'organisations-e2e-secret';
    const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
    const logger = { info() {}, warn() {}, debug() {}, error() {} };
    const app = await createApplication({ logger });
    await app.start(0);
    apps.push(app);
    return `${app.address}/${app.apiPrefix}`;
  };

  const call = async (api: string, method: string, path: string, body?: unknown, token?: string) => {
    const response = await fetch(`${api}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  };

  const tokenOf = async (api: string, email: string, roles: string[] = ['host']) => {
    await call(api, 'POST', '/accounts', { email, password: 'a long password', roles });
    const signedIn = await call(api, 'POST', '/accounts/login', { email, password: 'a long password' });
    return signedIn.body.token as string;
  };

  /** A listing drafted and published by a host. */
  const listing = async (api: string, host: string) => {
    const drafted = await call(
      api,
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 4,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'moderate',
      },
      host,
    );
    expect(drafted.status).toBe(201);
    expect((await call(api, 'POST', `/listings/${drafted.body.id}/publish`, undefined, host)).status).toBe(204);
    return drafted.body.id as string;
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-organisations-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.TOKEN_SECRET;
  });

  it('a host creates an organisation, moves a listing into it, and its owner reads it', async () => {
    const api = await boot();
    const host = await tokenOf(api, 'owner@example.com');
    const created = await call(api, 'POST', '/organisations', { name: '  Lisbon Stays  ' }, host);
    expect(created.status).toBe(201);
    const organisationId = created.body.id as string;

    const placeId = await listing(api, host);
    expect((await call(api, 'GET', `/listings/${placeId}`, undefined, host)).body.organisationId).toBeNull();

    const moved = await call(api, 'POST', `/listings/${placeId}/move-to-organisation`, { organisationId }, host);
    expect(moved.status).toBe(204);

    expect((await call(api, 'GET', `/listings/${placeId}`, undefined, host)).body.organisationId).toBe(organisationId);

    const read = await call(api, 'GET', `/organisations/${organisationId}`, undefined, host);
    expect(read.status).toBe(200);
    expect(read.body).toEqual({
      id: organisationId,
      name: 'Lisbon Stays',
      ownerId: expect.any(String),
      listingIds: [placeId],
      members: [],
    });

    const mine = await call(api, 'GET', '/organisations/mine', undefined, host);
    expect(mine.status).toBe(200);
    expect(mine.body.map((organisation: { id: string }) => organisation.id)).toEqual([organisationId]);
  });

  it('lists the organisations of an owner, the most recently created first', async () => {
    const api = await boot();
    const host = await tokenOf(api, 'lister@example.com');
    const first = (await call(api, 'POST', '/organisations', { name: 'First' }, host)).body.id as string;
    const second = (await call(api, 'POST', '/organisations', { name: 'Second' }, host)).body.id as string;

    const mine = await call(api, 'GET', '/organisations/mine', undefined, host);
    expect(mine.body.map((organisation: { id: string }) => organisation.id)).toEqual([second, first]);
  });

  it('refuses what the product refuses, and shows an organisation to its owner alone', async () => {
    const api = await boot();
    const owner = await tokenOf(api, 'owner2@example.com');
    const otherHost = await tokenOf(api, 'other-host@example.com');
    const traveller = await tokenOf(api, 'traveller@example.com', ['traveller']);

    // A name of only spaces, and a name too long, are refused by the domain.
    expect((await call(api, 'POST', '/organisations', { name: '   ' }, owner)).status).toBe(422);
    expect((await call(api, 'POST', '/organisations', { name: 'x'.repeat(101) }, owner)).status).toBe(422);

    // Only a host creates an organisation.
    expect((await call(api, 'POST', '/organisations', { name: 'Travellers' }, traveller)).status).toBe(403);

    const organisationId = (await call(api, 'POST', '/organisations', { name: 'Owned' }, owner)).body.id as string;

    // Another host, and a traveller, do not see the organisation at all.
    expect((await call(api, 'GET', `/organisations/${organisationId}`, undefined, otherHost)).status).toBe(404);
    expect((await call(api, 'GET', `/organisations/${organisationId}`, undefined, traveller)).status).toBe(404);

    // Another host cannot move their listing into an organisation they do not own.
    const placeId = await listing(api, otherHost);
    expect(
      (await call(api, 'POST', `/listings/${placeId}/move-to-organisation`, { organisationId }, otherHost)).status,
    ).toBe(422);

    // A listing belongs to one organisation at most.
    const ownPlace = await listing(api, owner);
    expect(
      (await call(api, 'POST', `/listings/${ownPlace}/move-to-organisation`, { organisationId }, owner)).status,
    ).toBe(204);
    const second = (await call(api, 'POST', '/organisations', { name: 'Second' }, owner)).body.id as string;
    expect(
      (await call(api, 'POST', `/listings/${ownPlace}/move-to-organisation`, { organisationId: second }, owner)).status,
    ).toBe(422);
    expect((await call(api, 'GET', `/listings/${ownPlace}`, undefined, owner)).body.organisationId).toBe(
      organisationId,
    );
  });

  it('the owner brings members in as a manager or a viewer; the owner and each member read them, and no one else', async () => {
    const api = await boot();
    const owner = await tokenOf(api, 'owner3@example.com');
    const manager = await tokenOf(api, 'manager@example.com', ['traveller']);
    const viewer = await tokenOf(api, 'viewer@example.com', ['traveller']);
    const stranger = await tokenOf(api, 'stranger@example.com', ['traveller']);
    const organisationId = (await call(api, 'POST', '/organisations', { name: 'Team' }, owner)).body.id as string;
    const members = `/organisations/${organisationId}/members`;

    expect((await call(api, 'POST', members, { email: 'manager@example.com', role: 'manager' }, owner)).status).toBe(
      204,
    );
    expect((await call(api, 'POST', members, { email: 'viewer@example.com', role: 'viewer' }, owner)).status).toBe(204);
    // Adding an account again changes its permission: it is one membership, not two.
    expect((await call(api, 'POST', members, { email: 'viewer@example.com', role: 'manager' }, owner)).status).toBe(
      204,
    );

    const read = await call(api, 'GET', `/organisations/${organisationId}`, undefined, owner);
    expect(read.body.members).toEqual([
      { accountId: expect.any(String), email: 'manager@example.com', role: 'manager' },
      { accountId: expect.any(String), email: 'viewer@example.com', role: 'manager' },
    ]);
    expect((await call(api, 'GET', `/organisations/${organisationId}`, undefined, manager)).status).toBe(200);
    expect((await call(api, 'GET', `/organisations/${organisationId}`, undefined, viewer)).status).toBe(200);
    expect((await call(api, 'GET', `/organisations/${organisationId}`, undefined, stranger)).status).toBe(404);

    // Only the owner brings members in; the owner is no member; an unknown email and a permission that is neither are refused.
    expect((await call(api, 'POST', members, { email: 'stranger@example.com', role: 'viewer' }, manager)).status).toBe(
      403,
    );
    expect((await call(api, 'POST', members, { email: 'stranger@example.com', role: 'viewer' }, stranger)).status).toBe(
      404,
    );
    expect((await call(api, 'POST', members, { email: 'owner3@example.com', role: 'viewer' }, owner)).status).toBe(422);
    expect((await call(api, 'POST', members, { email: 'nobody@example.com', role: 'viewer' }, owner)).status).toBe(404);
    expect((await call(api, 'POST', members, { email: 'stranger@example.com', role: 'owner' }, owner)).status).toBe(
      422,
    );
  });

  it('a manager acts on the organisation’s listings, a viewer only reads them, and a removed member loses both at once', async () => {
    const api = await boot();
    const owner = await tokenOf(api, 'owner4@example.com');
    const manager = await tokenOf(api, 'manager2@example.com', ['traveller']);
    const viewer = await tokenOf(api, 'viewer2@example.com', ['traveller']);
    const outsider = await tokenOf(api, 'outsider@example.com', ['traveller']);
    const organisationId = (await call(api, 'POST', '/organisations', { name: 'Shared' }, owner)).body.id as string;
    const members = `/organisations/${organisationId}/members`;
    await call(api, 'POST', members, { email: 'manager2@example.com', role: 'manager' }, owner);
    await call(api, 'POST', members, { email: 'viewer2@example.com', role: 'viewer' }, owner);

    const drafted = await call(
      api,
      'POST',
      '/listings',
      {
        title: 'Shared place',
        city: 'Porto',
        capacity: 2,
        nightlyPrice: 9000,
        cleaningFee: 0,
        cancellationPolicy: 'moderate',
      },
      owner,
    );
    const placeId = drafted.body.id as string;
    const moved = await call(api, 'POST', `/listings/${placeId}/move-to-organisation`, { organisationId }, owner);
    expect(moved.status).toBe(204);

    // Both members read the draft, which lists among their own; a stranger does not see it.
    expect((await call(api, 'GET', `/listings/${placeId}`, undefined, manager)).status).toBe(200);
    expect((await call(api, 'GET', `/listings/${placeId}`, undefined, viewer)).status).toBe(200);
    expect((await call(api, 'GET', `/listings/${placeId}`, undefined, outsider)).status).toBe(404);
    const viewerLists = await call(api, 'GET', '/listings/mine', undefined, viewer);
    expect(viewerLists.body.map((place: { id: string }) => place.id)).toEqual([placeId]);

    // A manager changes the listing as its host does; a viewer changes nothing, and a manager cannot move it.
    expect((await call(api, 'POST', `/listings/${placeId}/publish`, undefined, manager)).status).toBe(204);
    expect((await call(api, 'POST', `/listings/${placeId}/suspend`, undefined, viewer)).status).toBe(403);
    expect((await call(api, 'POST', `/listings/${placeId}/suspend`, undefined, manager)).status).toBe(204);
    expect(
      (await call(api, 'POST', `/listings/${placeId}/move-to-organisation`, { organisationId }, manager)).status,
    ).toBe(403);

    // A viewer reads the bookings of the listing; a traveller who is no member does not see the listing at all.
    expect((await call(api, 'GET', `/listings/${placeId}/bookings`, undefined, viewer)).status).toBe(200);
    expect((await call(api, 'GET', `/listings/${placeId}/bookings`, undefined, outsider)).status).toBe(404);

    // The owner removes both members; each loses what it had at once.
    const view = (await call(api, 'GET', `/organisations/${organisationId}`, undefined, owner)).body;
    const accountOf = (email: string) =>
      view.members.find((member: { email: string }) => member.email === email).accountId as string;
    expect(
      (await call(api, 'POST', `${members}/${accountOf('viewer2@example.com')}/remove`, undefined, owner)).status,
    ).toBe(204);
    expect(
      (await call(api, 'POST', `${members}/${accountOf('manager2@example.com')}/remove`, undefined, owner)).status,
    ).toBe(204);
    expect(
      (await call(api, 'POST', `${members}/${accountOf('manager2@example.com')}/remove`, undefined, owner)).status,
    ).toBe(404);

    expect((await call(api, 'GET', `/organisations/${organisationId}`, undefined, manager)).status).toBe(404);
    // Suspended, the listing is no longer seen by a removed member: it does not exist for them.
    expect((await call(api, 'POST', `/listings/${placeId}/archive`, undefined, manager)).status).toBe(404);
    expect((await call(api, 'GET', '/listings/mine', undefined, viewer)).body).toEqual([]);
    expect(
      (await call(api, 'GET', '/listings/mine', undefined, owner)).body.map((place: { id: string }) => place.id),
    ).toEqual([placeId]);
  });
});
