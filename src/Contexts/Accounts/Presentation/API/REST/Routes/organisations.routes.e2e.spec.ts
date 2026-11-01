import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * Organisations over HTTP, as a client speaks them: a change is answered 202 and read at /v1/operations, a read at once.
 * A listing moves into an organisation through Listings' route; the listing reads which one it is in (ADR 27).
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-organisations-')), 'openstay.sqlite');

beforeAll(async () => {
  process.env.DATABASE_PATH = databasePath;
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const LOFT = {
  title: 'Canal-side loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 3000,
  cancellationPolicy: 'moderate',
};

async function call(method: string, path: string, body?: unknown, token?: string) {
  return fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Reads an operation until it has an outcome, as the caller that sent the change. */
async function outcome(operationId: string, token?: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const response = await fetch(`${api}/operations/${operationId}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    const body = await response.json();
    if (body.status !== 'PENDING') return body;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('the operation never ended');
}

/** Sends a change, and waits for its outcome. */
async function command(method: string, path: string, body?: unknown, token?: string) {
  const response = await call(method, path, body, token);
  expect(response.status).toBe(202);
  return outcome((await response.json()).operationId, token);
}

/** Signs an account up with these roles, and answers its token. */
async function accountWith(email: string, roles: string[]): Promise<string> {
  const done = await command('POST', '/accounts', { email, password: 'correct horse', roles });
  expect(done.status).toBe('SUCCESS');
  const { token } = await (await call('POST', '/accounts/login', { email, password: 'correct horse' })).json();
  return token;
}

async function createOrganisation(token: string, name: string): Promise<string> {
  const done = await command('POST', '/organisations', { name }, token);
  expect(done.status).toBe('SUCCESS');
  return done.result.id as string;
}

async function draftListing(token: string): Promise<string> {
  const done = await command('POST', '/listings', LOFT, token);
  expect(done.status).toBe('SUCCESS');
  return done.result as string;
}

function expectRefused(done: { status: string; error: { type: string } }, type: string) {
  expect(done.status).toBe('ERROR');
  expect(done.error.type).toBe(type);
}

describe('organisations', () => {
  it('lets a host create an organisation, which the host reads as its owner', async () => {
    const host = await accountWith('ines.host@example.org', ['host']);
    const id = await createOrganisation(host, 'Lisbon Stays');

    const response = await call('GET', `/organisations/${id}`, undefined, host);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      id,
      name: 'Lisbon Stays',
      ownerId: expect.any(String),
      listingIds: [],
      members: [],
    });
  });

  it('refuses a name that is blank, or longer than 100 characters', async () => {
    const host = await accountWith('blank.host@example.org', ['host']);

    expectRefused(await command('POST', '/organisations', { name: '   ' }, host), 'InvalidOrganisationName');
    expectRefused(await command('POST', '/organisations', { name: 'x'.repeat(101) }, host), 'InvalidOrganisationName');
  });

  it('answers an organisation to its owner alone, and not to anyone else', async () => {
    const owner = await accountWith('owner.host@example.org', ['host']);
    const other = await accountWith('other.host@example.org', ['host']);
    const id = await createOrganisation(owner, 'Private Stays');

    expect((await call('GET', `/organisations/${id}`, undefined, other)).status).toBe(404);
    expect((await call('GET', `/organisations/${id}`)).status).toBe(404);
  });

  it('lists the organisations the signed-in host owns, the most recently created first', async () => {
    const host = await accountWith('list.host@example.org', ['host']);
    await createOrganisation(host, 'First company');
    await createOrganisation(host, 'Second company');

    const response = await call('GET', '/organisations/mine', undefined, host);
    expect(response.status).toBe(200);
    const names = ((await response.json()) as { name: string }[]).map(organisation => organisation.name);
    expect(names).toEqual(['Second company', 'First company']);
  });

  it('asks for a signed-in caller to list their organisations', async () => {
    expect((await call('GET', '/organisations/mine')).status).toBe(401);
  });

  it('moves a listing its host hosts into an organisation the host owns, and shows it on the listing', async () => {
    const host = await accountWith('move.host@example.org', ['host']);
    const organisation = await createOrganisation(host, 'Move Stays');
    const listing = await draftListing(host);

    const moved = await command(
      'POST',
      `/listings/${listing}/move-to-organisation`,
      { organisationId: organisation },
      host,
    );
    expect(moved.status).toBe('SUCCESS');

    const read = await (await call('GET', `/listings/${listing}`, undefined, host)).json();
    expect(read.organisationId).toBe(organisation);
    expect(read.hostId).toEqual(expect.any(String));

    // The organisation learns of the move from Listings' fact, once it is relayed; the list fills after the move.
    let listingIds: string[] = [];
    for (let attempt = 0; attempt < 100 && !listingIds.includes(listing); attempt++) {
      const body = await (await call('GET', `/organisations/${organisation}`, undefined, host)).json();
      listingIds = body.listingIds;
      if (!listingIds.includes(listing)) await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(listingIds).toEqual([listing]);
  });

  it('refuses a listing that is already in an organisation, whichever it is', async () => {
    const host = await accountWith('again.host@example.org', ['host']);
    const first = await createOrganisation(host, 'First home');
    const second = await createOrganisation(host, 'Second home');
    const listing = await draftListing(host);
    await command('POST', `/listings/${listing}/move-to-organisation`, { organisationId: first }, host);

    const again = await command('POST', `/listings/${listing}/move-to-organisation`, { organisationId: second }, host);
    expectRefused(again, 'ListingAlreadyInOrganisation');
    const read = await (await call('GET', `/listings/${listing}`, undefined, host)).json();
    expect(read.organisationId).toBe(first);
  });

  it('refuses a move into an organisation the caller does not own', async () => {
    const owner = await accountWith('theirs.host@example.org', ['host']);
    const host = await accountWith('mine.host@example.org', ['host']);
    const theirs = await createOrganisation(owner, 'Not mine');
    const listing = await draftListing(host);

    const done = await command('POST', `/listings/${listing}/move-to-organisation`, { organisationId: theirs }, host);
    expectRefused(done, 'NotTheOrganisationOwner');
    expect((await (await call('GET', `/listings/${listing}`, undefined, host)).json()).organisationId).toBeNull();
  });

  it('refuses a move of a listing its caller does not host', async () => {
    const host = await accountWith('host.of.listing@example.org', ['host']);
    const other = await accountWith('not.the.host@example.org', ['host']);
    const organisation = await createOrganisation(other, 'Their company');
    const listing = await draftListing(host);

    const done = await command(
      'POST',
      `/listings/${listing}/move-to-organisation`,
      { organisationId: organisation },
      other,
    );
    expect(done.status).toBe('ERROR');
  });

  it('brings a member in by email, as a manager or a viewer, and shows the members to the owner and to them', async () => {
    const owner = await accountWith('boss.host@example.org', ['host']);
    const viewer = await accountWith('view.member@example.org', ['traveller']);
    const organisation = await createOrganisation(owner, 'Team Stays');

    const added = await command(
      'POST',
      `/organisations/${organisation}/members`,
      { email: 'view.member@example.org', role: 'viewer' },
      owner,
    );
    expect(added.status).toBe('SUCCESS');

    for (const token of [owner, viewer]) {
      const read = await (await call('GET', `/organisations/${organisation}`, undefined, token)).json();
      expect(read.members).toEqual([
        { accountId: expect.any(String), email: 'view.member@example.org', role: 'viewer' },
      ]);
    }
  });

  it("lets a manager act on the organisation's listings as their host would, and a viewer only read them, drafts included", async () => {
    const owner = await accountWith('shared.owner@example.org', ['host']);
    const manager = await accountWith('shared.manager@example.org', ['host']);
    const viewer = await accountWith('shared.viewer@example.org', ['traveller']);
    const stranger = await accountWith('shared.stranger@example.org', ['traveller']);
    const organisation = await createOrganisation(owner, 'Shared Stays');
    await command(
      'POST',
      `/organisations/${organisation}/members`,
      { email: 'shared.manager@example.org', role: 'manager' },
      owner,
    );
    await command(
      'POST',
      `/organisations/${organisation}/members`,
      { email: 'shared.viewer@example.org', role: 'viewer' },
      owner,
    );

    const listing = await draftListing(owner);
    const moved = await command(
      'POST',
      `/listings/${listing}/move-to-organisation`,
      { organisationId: organisation },
      owner,
    );
    expect(moved.status).toBe('SUCCESS');

    // A draft is seen by the members of its organisation, and by no one else.
    expect((await call('GET', `/listings/${listing}`, undefined, viewer)).status).toBe(200);
    expect((await call('GET', `/listings/${listing}`, undefined, stranger)).status).toBe(404);

    // A viewer changes nothing; a manager publishes it, as its host would.
    expectRefused(await command('POST', `/listings/${listing}/publish`, undefined, viewer), 'NotTheHost');
    expect((await command('POST', `/listings/${listing}/publish`, undefined, manager)).status).toBe('SUCCESS');
    expect((await call('GET', `/listings/${listing}`, undefined, stranger)).status).toBe(200);

    // The organisation's listings are in its members' lists, whatever their permission.
    const mine = (await (await call('GET', '/listings/mine', undefined, viewer)).json()) as { id: string }[];
    expect(mine.map(each => each.id)).toContain(listing);
  });

  it('takes from a removed member what it held, at once', async () => {
    const owner = await accountWith('leaving.owner@example.org', ['host']);
    const manager = await accountWith('leaving.manager@example.org', ['host']);
    const organisation = await createOrganisation(owner, 'Leaving Stays');
    await command(
      'POST',
      `/organisations/${organisation}/members`,
      { email: 'leaving.manager@example.org', role: 'manager' },
      owner,
    );
    const listing = await draftListing(owner);
    await command('POST', `/listings/${listing}/move-to-organisation`, { organisationId: organisation }, owner);

    const { members } = await (await call('GET', `/organisations/${organisation}`, undefined, owner)).json();
    expect((await call('GET', `/listings/${listing}`, undefined, manager)).status).toBe(200);

    const removed = await command(
      'POST',
      `/organisations/${organisation}/members/${members[0].accountId}/remove`,
      undefined,
      owner,
    );
    expect(removed.status).toBe('SUCCESS');
    expect((await call('GET', `/listings/${listing}`, undefined, manager)).status).toBe(404);
    expect((await call('GET', `/organisations/${organisation}`, undefined, manager)).status).toBe(404);
    expect((await command('POST', `/listings/${listing}/publish`, undefined, manager)).status).toBe('ERROR');
  });

  it('refuses a member the owner cannot bring in, and a member who brings another in', async () => {
    const owner = await accountWith('refuse.owner@example.org', ['host']);
    const manager = await accountWith('refuse.manager@example.org', ['host']);
    await accountWith('refuse.guest@example.org', ['traveller']);
    const organisation = await createOrganisation(owner, 'Strict Stays');
    const members = `/organisations/${organisation}/members`;

    expectRefused(
      await command('POST', members, { email: 'refuse.owner@example.org', role: 'viewer' }, owner),
      'OwnerCannotBeMember',
    );
    expectRefused(
      await command('POST', members, { email: 'refuse.guest@example.org', role: 'editor' }, owner),
      'UnknownOrganisationPermission',
    );
    expect((await command('POST', members, { email: 'nobody@example.org', role: 'viewer' }, owner)).status).toBe(
      'ERROR',
    );

    await command('POST', members, { email: 'refuse.manager@example.org', role: 'manager' }, owner);
    expectRefused(
      await command('POST', members, { email: 'refuse.guest@example.org', role: 'viewer' }, manager),
      'NotTheOrganisationOwner',
    );
  });
});
