import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A host's page, the direct channel (the direct-channel storm), over HTTP as a client sees it: opened, renamed and given its
 * listings through 202 routes followed at /v1/operations/:id, and read by anyone at GET /v1/host-pages/{name}, where the listings
 * that show are decided at the read.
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

const unique = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

type Outcome = { status: string; result?: { id: string }; error?: unknown };

async function settled(operationId: string, token?: string): Promise<Outcome> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Outcome;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token?: string): Promise<Outcome> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(roles: string[] = ['host'], email = `host-page.${unique()}@example.com`) {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return { token: ((await login.json()) as { token: string }).token, email };
}

async function listing(host: string, title: string, publish = true): Promise<string> {
  const drafted = await command(
    'POST',
    '/listings',
    { title, city: 'Porto', capacity: 2, nightlyPrice: 12000, cleaningFee: 0, cancellationPolicy: 'flexible' },
    host,
  );
  const id = drafted.result!.id;
  if (publish) expect((await command('POST', `/listings/${id}/publish`, undefined, host)).status).toBe('SUCCESS');
  return id;
}

async function openPage(name: string, token: string, organisationId?: string): Promise<Outcome> {
  return command('POST', '/host-pages', { name, ...(organisationId ? { organisationId } : {}) }, token);
}

type Page = {
  name: string;
  ownerName: string | null;
  listings: { id: string; title: string; city: string; coverPhoto: string | null; nightlyPrice: number }[];
};

async function page(name: string): Promise<{ status: number; body: Page }> {
  const read = await request('GET', `/host-pages/${name}`);
  return { status: read.status, body: (await read.json()) as Page };
}

const shown = async (name: string) => (await page(name)).body.listings.map(each => each.id);

type Mine = { id: string; name: string; owner: { kind: string; id: string }; picked: boolean; listingIds: string[] };

async function mine(token: string): Promise<Mine[]> {
  const read = await request('GET', '/host-pages/mine', undefined, token);
  expect(read.status).toBe(200);
  return (await read.json()) as Mine[];
}

describe('POST /v1/host-pages and GET /v1/host-pages/{name}', () => {
  it('opens the caller’s page, which shows anyone their published listed listings until they pick, as cards', async () => {
    const host = await account();
    const name = `casa-${unique()}`;
    const shownOne = await listing(host.token, 'Casa do Rio');
    await listing(host.token, 'A draft', false);
    const unlisted = await listing(host.token, 'Unlisted');
    await command('PUT', `/listings/${unlisted}/visibility`, { visibility: 'unlisted' }, host.token);

    const opened = await openPage(name, host.token);
    expect(opened.status).toBe('SUCCESS');
    expect(opened.result!.id).toEqual(expect.any(String));

    const read = await page(name);
    expect(read.status).toBe(200);
    expect(read.body).toEqual({
      name,
      ownerName: null,
      listings: [
        {
          id: shownOne,
          title: 'Casa do Rio',
          city: 'Porto',
          coverPhoto: null,
          nightlyPrice: 12000,
          currency: 'EUR',
          free: false,
          rating: null,
        },
      ],
    });
    expect(JSON.stringify(read.body)).not.toContain(host.email);
  });

  it('answers a name no page has with 404', async () => {
    expect((await page(`nobody-${unique()}`)).status).toBe(404);
  });

  it('refuses a name that is not one, a name taken, and a second page for one owner, each by its rule', async () => {
    const host = await account();
    const other = await account();
    const name = `taken-${unique()}`;

    for (const invalid of ['Casa', 'ab', '-casa', 'casa_azul', 'mine']) {
      expect(await openPage(invalid, host.token)).toMatchObject({ status: 'ERROR', error: 'InvalidHostPageName' });
    }
    expect((await openPage(name, host.token)).status).toBe('SUCCESS');
    expect(await openPage(name, other.token)).toMatchObject({ status: 'ERROR', error: 'HostPageNameTaken' });
    expect(await openPage(`second-${unique()}`, host.token)).toMatchObject({
      status: 'ERROR',
      error: 'OwnerAlreadyHasHostPage',
    });
  });

  it('answers a body without a name as a 400 of its shape, and a caller nobody signed in as a 401', async () => {
    const host = await account();
    expect((await request('POST', '/host-pages', {}, host.token)).status).toBe(400);
    expect((await request('POST', '/host-pages', { name: 'casa-azul' })).status).toBe(401);
    expect((await request('GET', '/host-pages/mine')).status).toBe(401);
  });
});

describe('PUT /v1/host-pages/{id}/listings', () => {
  it('shows the listings picked in the order picked, and leaves out at the read one unpublished or moved, back once published again', async () => {
    const host = await account();
    const name = `picked-${unique()}`;
    const first = await listing(host.token, 'First');
    const second = await listing(host.token, 'Second');
    const draft = await listing(host.token, 'Draft', false);
    const moved = await listing(host.token, 'Moved');
    const pageId = (await openPage(name, host.token)).result!.id;

    expect(
      (
        await command(
          'PUT',
          `/host-pages/${pageId}/listings`,
          { listingIds: [second, draft, moved, first] },
          host.token,
        )
      ).status,
    ).toBe('SUCCESS');
    expect(await shown(name)).toEqual([second, moved, first]);

    expect((await command('POST', `/listings/${second}/suspend`, undefined, host.token)).status).toBe('SUCCESS');
    expect(await shown(name)).toEqual([moved, first]);
    expect((await command('POST', `/listings/${second}/publish`, undefined, host.token)).status).toBe('SUCCESS');
    expect(await shown(name)).toEqual([second, moved, first]);

    const organisationId = (await command('POST', '/organisations', { name: `Org ${unique()}` }, host.token)).result!
      .id;
    await command('POST', `/listings/${moved}/move-to-organisation`, { organisationId }, host.token);
    expect(await shown(name)).toEqual([second, first]);

    expect((await command('POST', `/listings/${draft}/publish`, undefined, host.token)).status).toBe('SUCCESS');
    expect(await shown(name)).toEqual([second, draft, first]);

    expect(await mine(host.token)).toEqual([
      {
        id: pageId,
        name,
        owner: { kind: 'account', id: expect.any(String) },
        picked: true,
        listingIds: [second, draft, moved, first],
        shownListingIds: [second, draft, first],
      },
    ]);
  });

  it('refuses a listing that is not the owner’s, and a caller who may not change the page', async () => {
    const host = await account();
    const other = await account();
    const theirs = await listing(other.token, 'Theirs');
    const own = await listing(host.token, 'Own');
    const pageId = (await openPage(`refuse-${unique()}`, host.token)).result!.id;

    expect(
      await command('PUT', `/host-pages/${pageId}/listings`, { listingIds: [own, theirs] }, host.token),
    ).toMatchObject({ status: 'ERROR', error: 'ListingNotTheOwners' });
    expect(await command('PUT', `/host-pages/${pageId}/listings`, { listingIds: [] }, other.token)).toMatchObject({
      status: 'ERROR',
      error: 'NotYourHostPage',
    });
    expect((await mine(host.token))[0]).toMatchObject({ picked: false, listingIds: [] });
  });
});

describe('PUT /v1/host-pages/{id}/name', () => {
  it('renames the page: the new name answers, the old one is free at once and redirects nowhere', async () => {
    const host = await account();
    const other = await account();
    const before = `before-${unique()}`;
    const after = `after-${unique()}`;
    const pageId = (await openPage(before, host.token)).result!.id;

    expect((await command('PUT', `/host-pages/${pageId}/name`, { name: after }, host.token)).status).toBe('SUCCESS');
    expect((await page(after)).status).toBe(200);
    expect((await page(before)).status).toBe(404);
    expect((await openPage(before, other.token)).status).toBe('SUCCESS');

    expect(await command('PUT', `/host-pages/${pageId}/name`, { name: before }, host.token)).toMatchObject({
      status: 'ERROR',
      error: 'HostPageNameTaken',
    });
    expect(await command('PUT', `/host-pages/${pageId}/name`, { name: 'Not A Name' }, host.token)).toMatchObject({
      status: 'ERROR',
      error: 'InvalidHostPageName',
    });
    expect(await command('PUT', `/host-pages/${pageId}/name`, { name: `x-${unique()}` }, other.token)).toMatchObject({
      status: 'ERROR',
      error: 'NotYourHostPage',
    });
  });
});

describe('Accounts → Listings', () => {
  it('opens the page of an organisation Accounts made, under the id it answered, for its owner and managers only', async () => {
    const owner = await account();
    const manager = await account(['traveller']);
    const viewer = await account(['traveller']);
    const organisationName = `Agence ${unique()}`;
    const organisationId = (await command('POST', '/organisations', { name: organisationName }, owner.token)).result!
      .id;
    for (const [member, role] of [
      [manager, 'manager'],
      [viewer, 'viewer'],
    ] as const) {
      await command('POST', `/organisations/${organisationId}/members`, { email: member.email, role }, owner.token);
    }
    const homeOfTheOrganisation = await listing(owner.token, 'Organisation home');
    await command('POST', `/listings/${homeOfTheOrganisation}/move-to-organisation`, { organisationId }, owner.token);

    expect(await openPage(`agence-${unique()}`, viewer.token, organisationId)).toMatchObject({
      status: 'ERROR',
      error: 'NotAllowedForOrganisation',
    });
    const name = `agence-${unique()}`;
    const opened = await openPage(name, manager.token, organisationId);
    expect(opened.status).toBe('SUCCESS');

    const read = await page(name);
    expect(read.body.ownerName).toBe(organisationName);
    expect(read.body.listings.map(each => each.id)).toEqual([homeOfTheOrganisation]);

    for (const token of [owner.token, manager.token]) {
      expect((await mine(token)).find(each => each.owner.kind === 'organisation')).toMatchObject({
        id: opened.result!.id,
        owner: { kind: 'organisation', id: organisationId },
      });
    }
    expect((await mine(viewer.token)).some(each => each.owner.id === organisationId)).toBe(false);
  });
});
