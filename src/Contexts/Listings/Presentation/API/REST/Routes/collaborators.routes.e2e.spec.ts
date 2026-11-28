import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * An owner brings managers and viewers into an organisation. A manager acts on its listings as their host does, a viewer
 * reads what a manager reads and changes nothing, and a member removed or made a viewer loses what it lost at once.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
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

async function settled(operationId: string, token?: string): Promise<{ status: string; result?: { id: string } }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as { status: string; result?: { id: string } };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

/** A host's organisation, with a draft listing moved into it: the owner, and the listing's id. */
async function organisationWithListing(owner: string): Promise<{ organisationId: string; listingId: string }> {
  const organisationId = (await command('POST', '/organisations', { name: 'Casa Azul' }, owner)).result!.id;
  const drafted = await command(
    'POST',
    '/listings',
    {
      title: 'A place',
      city: 'Porto',
      capacity: 2,
      nightlyPrice: 10000,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
    },
    owner,
  );
  const listingId = drafted.result!.id;
  await command('POST', `/listings/${listingId}/move-to-organisation`, { organisationId }, owner);
  return { organisationId, listingId };
}

async function members(organisationId: string, token: string) {
  const read = await request('GET', `/organisations/${organisationId}`, undefined, token);
  return {
    status: read.status,
    body: (await read.json()) as { members: { accountId: string; email: string; role: string }[] },
  };
}

async function memberIdOf(organisationId: string, owner: string, email: string): Promise<string> {
  const found = (await members(organisationId, owner)).body.members.find(member => member.email === email);
  return found!.accountId;
}

describe('Collaborators: members of an organisation and what each may do on its listings', () => {
  it('the owner brings a manager and a viewer in, and the owner, its members and no one else read them', async () => {
    const owner = await account('collab-owner-1@example.com', ['host']);
    const manager = await account('collab-manager-1@example.com', ['traveller']);
    const viewer = await account('collab-viewer-1@example.com', ['traveller']);
    const stranger = await account('collab-stranger-1@example.com', ['host']);
    const { organisationId } = await organisationWithListing(owner);

    expect(
      (
        await command(
          'POST',
          `/organisations/${organisationId}/members`,
          { email: 'collab-manager-1@example.com', role: 'manager' },
          owner,
        )
      ).status,
    ).toBe('SUCCESS');
    expect(
      (
        await command(
          'POST',
          `/organisations/${organisationId}/members`,
          { email: 'collab-viewer-1@example.com', role: 'viewer' },
          owner,
        )
      ).status,
    ).toBe('SUCCESS');

    for (const token of [owner, manager, viewer]) {
      const read = await members(organisationId, token);
      expect(read.status).toBe(200);
      expect(read.body.members.map(member => [member.email, member.role])).toEqual([
        ['collab-manager-1@example.com', 'manager'],
        ['collab-viewer-1@example.com', 'viewer'],
      ]);
    }
    expect((await members(organisationId, stranger)).status).toBe(404);
  });

  it('adding a member again changes its role, and the owner is no member and an unknown email is refused', async () => {
    const owner = await account('collab-owner-2@example.com', ['host']);
    await account('collab-member-2@example.com', ['traveller']);
    const { organisationId } = await organisationWithListing(owner);
    const add = (email: string, role: string) =>
      command('POST', `/organisations/${organisationId}/members`, { email, role }, owner);

    expect((await add('collab-member-2@example.com', 'viewer')).status).toBe('SUCCESS');
    expect((await add('collab-member-2@example.com', 'manager')).status).toBe('SUCCESS');
    expect((await members(organisationId, owner)).body.members.map(member => member.role)).toEqual(['manager']);

    expect((await add('collab-owner-2@example.com', 'viewer')).status).toBe('ERROR');
    expect((await add('collab-nobody-2@example.com', 'viewer')).status).toBe('ERROR');
    expect((await add('collab-member-2@example.com', 'owner')).status).toBe('ERROR');
  });

  it('only the owner brings members in: a manager adding one is refused', async () => {
    const owner = await account('collab-owner-3@example.com', ['host']);
    const manager = await account('collab-manager-3@example.com', ['traveller']);
    await account('collab-guest-3@example.com', ['traveller']);
    const { organisationId } = await organisationWithListing(owner);
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'collab-manager-3@example.com', role: 'manager' },
      owner,
    );

    const refused = await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'collab-guest-3@example.com', role: 'viewer' },
      manager,
    );
    expect(refused.status).toBe('ERROR');
    expect((await members(organisationId, owner)).body.members.map(member => member.email)).toEqual([
      'collab-manager-3@example.com',
    ]);
  });

  it('a manager acts on the listing as its host does, and a viewer reads it and changes nothing', async () => {
    const owner = await account('collab-owner-4@example.com', ['host']);
    const manager = await account('collab-manager-4@example.com', ['traveller']);
    const viewer = await account('collab-viewer-4@example.com', ['traveller']);
    const { organisationId, listingId } = await organisationWithListing(owner);
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'collab-manager-4@example.com', role: 'manager' },
      owner,
    );
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'collab-viewer-4@example.com', role: 'viewer' },
      owner,
    );

    expect((await command('POST', `/listings/${listingId}/publish`, undefined, viewer)).status).toBe('ERROR');
    expect((await command('POST', `/listings/${listingId}/publish`, undefined, manager)).status).toBe('SUCCESS');

    const read = await request('GET', `/listings/${listingId}`, undefined, viewer);
    expect(((await read.json()) as { status: string }).status).toBe('published');
    expect((await command('POST', `/listings/${listingId}/suspend`, undefined, viewer)).status).toBe('ERROR');
    expect((await command('POST', `/listings/${listingId}/suspend`, undefined, manager)).status).toBe('SUCCESS');
  });

  it('a viewer reads a draft of the organisation, and a stranger does not', async () => {
    const owner = await account('collab-owner-5@example.com', ['host']);
    const viewer = await account('collab-viewer-5@example.com', ['traveller']);
    const stranger = await account('collab-stranger-5@example.com', ['traveller']);
    const { organisationId, listingId } = await organisationWithListing(owner);
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'collab-viewer-5@example.com', role: 'viewer' },
      owner,
    );

    const asViewer = await request('GET', `/listings/${listingId}`, undefined, viewer);
    expect(asViewer.status).toBe(200);
    expect(((await asViewer.json()) as { status: string }).status).toBe('draft');
    expect((await request('GET', `/listings/${listingId}`, undefined, stranger)).status).toBe(404);
  });

  it('a member removed loses what it had at once, and a manager made a viewer loses its manager rights at once', async () => {
    const owner = await account('collab-owner-6@example.com', ['host']);
    const manager = await account('collab-manager-6@example.com', ['traveller']);
    const { organisationId, listingId } = await organisationWithListing(owner);
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'collab-manager-6@example.com', role: 'manager' },
      owner,
    );
    const managerId = await memberIdOf(organisationId, owner, 'collab-manager-6@example.com');

    expect((await command('POST', `/listings/${listingId}/publish`, undefined, manager)).status).toBe('SUCCESS');

    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'collab-manager-6@example.com', role: 'viewer' },
      owner,
    );
    expect((await command('POST', `/listings/${listingId}/suspend`, undefined, manager)).status).toBe('ERROR');

    expect(
      (await command('POST', `/organisations/${organisationId}/members/${managerId}/remove`, undefined, owner)).status,
    ).toBe('SUCCESS');
    expect((await members(organisationId, manager)).status).toBe(404);
    expect((await command('POST', `/listings/${listingId}/suspend`, undefined, manager)).status).toBe('ERROR');
  });

  it('an organisation’s listings are listed to its members, and a member removed twice is refused the second time', async () => {
    const owner = await account('collab-owner-7@example.com', ['host']);
    const viewer = await account('collab-viewer-7@example.com', ['traveller']);
    const stranger = await account('collab-stranger-7@example.com', ['traveller']);
    const { organisationId, listingId } = await organisationWithListing(owner);
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'collab-viewer-7@example.com', role: 'viewer' },
      owner,
    );
    const viewerId = await memberIdOf(organisationId, owner, 'collab-viewer-7@example.com');

    const mine = (await (await request('GET', '/listings/mine', undefined, viewer)).json()) as { id: string }[];
    expect(mine.map(listing => listing.id)).toContain(listingId);
    const notMine = (await (await request('GET', '/listings/mine', undefined, stranger)).json()) as { id: string }[];
    expect(notMine.map(listing => listing.id)).not.toContain(listingId);

    expect(
      (await command('POST', `/organisations/${organisationId}/members/${viewerId}/remove`, undefined, owner)).status,
    ).toBe('SUCCESS');
    expect(
      (await command('POST', `/organisations/${organisationId}/members/${viewerId}/remove`, undefined, owner)).status,
    ).toBe('ERROR');
    const after = (await (await request('GET', '/listings/mine', undefined, viewer)).json()) as { id: string }[];
    expect(after.map(listing => listing.id)).not.toContain(listingId);
  });
});
