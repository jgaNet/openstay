import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A listing its host keeps out of the search (the unlisted-listing storm), over HTTP as a client sees it: `PUT
 * /v1/listings/:id/visibility` is accepted at once and its outcome followed at /v1/operations/:id; the search and the favourites
 * leave the listing out, while its page and its quotes answer as before.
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

const unique = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function accountWith(roles: string[], email = `unlisted.${unique()}@example.com`): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

async function settled(
  operationId: string,
  token?: string,
): Promise<{ status: string; result?: { id: string }; error?: unknown }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as { status: string; result?: { id: string }; error?: unknown };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token?: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

/** A listing drafted by a host in `city`, and published when `publish` is set; its id is the operation result. */
async function listing(host: string, city: string, publish: boolean): Promise<string> {
  const drafted = await command(
    'POST',
    '/listings',
    {
      title: 'Appartement du Vieux-Port',
      city,
      capacity: 4,
      nightlyPrice: 9000,
      cleaningFee: 2000,
      cancellationPolicy: 'moderate',
    },
    host,
  );
  const id = (drafted.result as { id: string }).id;
  if (publish) expect((await command('POST', `/listings/${id}/publish`, undefined, host)).status).toBe('SUCCESS');
  return id;
}

const setVisibility = (id: string, visibility: unknown, token?: string) =>
  command('PUT', `/listings/${id}/visibility`, { visibility }, token);

async function searched(city: string): Promise<string[]> {
  const response = await request('GET', `/listings?city=${encodeURIComponent(city)}&guests=4`);
  expect(response.status).toBe(200);
  return ((await response.json()) as { id: string }[]).map(each => each.id);
}

async function read(id: string, token?: string) {
  const response = await request('GET', `/listings/${id}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as {
    id: string;
    status: string;
    organisationId: string | null;
    visibility: string | null;
  };
}

const dayFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

describe('PUT /v1/listings/:id/visibility', () => {
  it('takes an unlisted listing out of the search, and puts it back once listed, with no approval', async () => {
    const host = await accountWith(['host']);
    const city = `Ville ${unique()}`;
    const id = await listing(host, city, true);
    expect(await searched(city)).toEqual([id]);

    expect(await setVisibility(id, 'unlisted', host)).toMatchObject({ status: 'SUCCESS' });
    expect(await searched(city)).toEqual([]);

    expect(await setVisibility(id, 'listed', host)).toMatchObject({ status: 'SUCCESS' });
    expect(await searched(city)).toEqual([id]);
  });

  it('leaves the page and the quotes as they were, and says the visibility to the host alone', async () => {
    const host = await accountWith(['host']);
    const traveller = await accountWith(['traveller']);
    const id = await listing(host, `Ville ${unique()}`, true);
    await setVisibility(id, 'unlisted', host);

    expect(await read(id)).toMatchObject({ id, status: 'published', visibility: null });
    expect(await read(id, traveller)).toMatchObject({ visibility: null });
    expect(await read(id, host)).toMatchObject({ visibility: 'unlisted' });
    expect(
      await command(
        'POST',
        '/quotes',
        { listingId: id, checkIn: dayFromNow(20), checkOut: dayFromNow(23), guests: 2 },
        traveller,
      ),
    ).toMatchObject({ status: 'SUCCESS' });
  });

  it('leaves an unlisted listing out of the favourites, and shows it again once listed', async () => {
    const host = await accountWith(['host']);
    const traveller = await accountWith(['traveller']);
    const id = await listing(host, `Ville ${unique()}`, true);
    await command('POST', `/listings/${id}/favourite`, undefined, traveller);

    const favourites = async () =>
      ((await (await request('GET', '/favourites', undefined, traveller)).json()) as { id: string }[]).map(
        each => each.id,
      );
    await setVisibility(id, 'unlisted', host);
    expect(await favourites()).toEqual([]);
    await setVisibility(id, 'listed', host);
    expect(await favourites()).toEqual([id]);
  });

  it('publishes a draft set to unlisted straight out of the search, and keeps it unlisted through a suspension', async () => {
    const host = await accountWith(['host']);
    const city = `Ville ${unique()}`;
    const id = await listing(host, city, false);
    expect(await setVisibility(id, 'unlisted', host)).toMatchObject({ status: 'SUCCESS' });
    expect((await command('POST', `/listings/${id}/publish`, undefined, host)).status).toBe('SUCCESS');
    expect(await searched(city)).toEqual([]);

    expect((await command('POST', `/listings/${id}/suspend`, undefined, host)).status).toBe('SUCCESS');
    expect((await command('POST', `/listings/${id}/publish`, undefined, host)).status).toBe('SUCCESS');
    expect(await searched(city)).toEqual([]);
    expect(await read(id, host)).toMatchObject({ status: 'published', visibility: 'unlisted' });
  });

  it('refuses another value by name, an archived listing, and anyone but its host; a missing caller at once', async () => {
    const host = await accountWith(['host']);
    const stranger = await accountWith(['host']);
    const id = await listing(host, `Ville ${unique()}`, true);

    expect(await setVisibility(id, 'private', host)).toMatchObject({ status: 'ERROR', error: 'UnknownVisibility' });
    expect(await setVisibility(id, 'unlisted', stranger)).toMatchObject({ status: 'ERROR' });
    expect(await read(id, host)).toMatchObject({ visibility: 'listed' });
    expect((await request('PUT', `/listings/${id}/visibility`, { visibility: 'unlisted' })).status).toBe(401);
    expect((await request('PUT', `/listings/${id}/visibility`, {}, host)).status).toBe(400);

    await command('POST', `/listings/${id}/archive`, undefined, host);
    expect(await setVisibility(id, 'unlisted', host)).toMatchObject({ status: 'ERROR', error: 'ListingIsArchived' });
  });
});

describe('Accounts → Listings', () => {
  it('lets a manager of an organisation made in Accounts, by the id it answered, unlist a listing in it; a viewer may not', async () => {
    const owner = await accountWith(['host']);
    const organisation = (await command('POST', '/organisations', { name: 'Charente Lets' }, owner)).result!.id;
    const memberOf = async (role: 'manager' | 'viewer') => {
      const email = `unlisted.${role}.${unique()}@example.com`;
      const token = await accountWith(['host'], email);
      expect((await command('POST', `/organisations/${organisation}/members`, { email, role }, owner)).status).toBe(
        'SUCCESS',
      );
      return token;
    };
    const manager = await memberOf('manager');
    const viewer = await memberOf('viewer');
    const city = `Ville ${unique()}`;
    const id = await listing(owner, city, true);
    await command('POST', `/listings/${id}/move-to-organisation`, { organisationId: organisation }, owner);

    expect(await setVisibility(id, 'unlisted', viewer)).toMatchObject({ status: 'ERROR' });
    expect(await setVisibility(id, 'unlisted', manager)).toMatchObject({ status: 'SUCCESS' });
    expect(await read(id, manager)).toMatchObject({ id, organisationId: organisation, visibility: 'unlisted' });
    expect(await searched(city)).toEqual([]);
  });
});
