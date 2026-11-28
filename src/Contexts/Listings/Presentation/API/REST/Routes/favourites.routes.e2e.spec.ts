import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The favourites API over HTTP, as a client sees it. A command is accepted at once and its outcome is followed at
 * /v1/operations/:id; a read answers at once. Hosts and travellers sign up and sign in through the accounts API.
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

async function accountWith(email: string, roles: string[]): Promise<string> {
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

/** A listing drafted by a host, and published when `publish` is set; its id is the operation result. */
async function listing(host: string, title: string, nightlyPrice: number, publish: boolean): Promise<string> {
  const drafted = await command(
    'POST',
    '/listings',
    {
      title,
      city: 'Lisbon',
      capacity: 4,
      nightlyPrice,
      cleaningFee: 3000,
      cancellationPolicy: 'moderate',
    },
    host,
  );
  const id = (drafted.result as { id: string }).id;
  if (publish) expect((await command('POST', `/listings/${id}/publish`, undefined, host)).status).toBe('SUCCESS');
  return id;
}

async function favourites(token?: string) {
  const response = await request('GET', '/favourites', undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as { id: string; title: string; city: string; nightlyPrice: number; status: string }[];
}

describe('POST /v1/listings/:id/favourite', () => {
  it('saves a published listing, which the favourites then show', async () => {
    const host = await accountWith('host.saves@example.com', ['host']);
    const traveller = await accountWith('traveller.saves@example.com', ['traveller']);
    const id = await listing(host, 'A saved flat', 12000, true);

    expect(await command('POST', `/listings/${id}/favourite`, undefined, traveller)).toMatchObject({
      status: 'SUCCESS',
    });
    expect(await favourites(traveller)).toEqual([
      { id, title: 'A saved flat', city: 'Lisbon', nightlyPrice: 12000, currency: 'EUR', status: 'published' },
    ]);
  });

  it('saving one already saved changes nothing', async () => {
    const host = await accountWith('host.twice@example.com', ['host']);
    const traveller = await accountWith('traveller.twice@example.com', ['traveller']);
    const id = await listing(host, 'Saved twice', 9000, true);

    await command('POST', `/listings/${id}/favourite`, undefined, traveller);
    expect((await command('POST', `/listings/${id}/favourite`, undefined, traveller)).status).toBe('SUCCESS');
    expect(await favourites(traveller)).toHaveLength(1);
  });

  it.each([
    ['a draft', 'draft'],
    ['a suspended listing', 'suspended'],
    ['an archived listing', 'archived'],
  ])('refuses %s as the operation error, and saves nothing', async (_, state) => {
    const host = await accountWith(`host.${state}@example.com`, ['host']);
    const traveller = await accountWith(`traveller.${state}@example.com`, ['traveller']);
    const id = await listing(host, `Not ${state}`, 9000, state !== 'draft');
    if (state === 'suspended') await command('POST', `/listings/${id}/suspend`, undefined, host);
    if (state === 'archived') await command('POST', `/listings/${id}/archive`, undefined, host);

    expect((await command('POST', `/listings/${id}/favourite`, undefined, traveller)).status).toBe('ERROR');
    expect(await favourites(traveller)).toEqual([]);
  });

  it('refuses a listing that does not exist as the operation error', async () => {
    const traveller = await accountWith('traveller.missing@example.com', ['traveller']);

    expect((await command('POST', '/listings/no-such-listing/favourite', undefined, traveller)).status).toBe('ERROR');
  });

  it('answers 401 to a caller nobody signed in', async () => {
    expect((await request('POST', '/listings/any/favourite')).status).toBe(401);
    expect((await request('POST', '/listings/any/unfavourite')).status).toBe(401);
  });
});

describe('POST /v1/listings/:id/unfavourite', () => {
  it('removes a saved listing from the favourites', async () => {
    const host = await accountWith('host.removes@example.com', ['host']);
    const traveller = await accountWith('traveller.removes@example.com', ['traveller']);
    const id = await listing(host, 'Removed again', 9000, true);
    await command('POST', `/listings/${id}/favourite`, undefined, traveller);

    expect((await command('POST', `/listings/${id}/unfavourite`, undefined, traveller)).status).toBe('SUCCESS');
    expect(await favourites(traveller)).toEqual([]);
  });

  it('removing a listing not saved changes nothing and is not an error', async () => {
    const traveller = await accountWith('traveller.never@example.com', ['traveller']);

    expect((await command('POST', '/listings/never-saved/unfavourite', undefined, traveller)).status).toBe('SUCCESS');
    expect(await favourites(traveller)).toEqual([]);
  });
});

describe('GET /v1/favourites', () => {
  it('lists the favourites the most recently saved first', async () => {
    const host = await accountWith('host.order@example.com', ['host']);
    const traveller = await accountWith('traveller.order@example.com', ['traveller']);
    const first = await listing(host, 'First saved', 9000, true);
    const second = await listing(host, 'Second saved', 9500, true);

    await command('POST', `/listings/${first}/favourite`, undefined, traveller);
    await command('POST', `/listings/${second}/favourite`, undefined, traveller);
    expect((await favourites(traveller)).map(each => each.id)).toEqual([second, first]);

    await command('POST', `/listings/${first}/unfavourite`, undefined, traveller);
    await command('POST', `/listings/${first}/favourite`, undefined, traveller);
    expect((await favourites(traveller)).map(each => each.id)).toEqual([first, second]);
  });

  it('keeps a listing suspended or archived since it was saved, with its state', async () => {
    const host = await accountWith('host.kept@example.com', ['host']);
    const traveller = await accountWith('traveller.kept@example.com', ['traveller']);
    const suspended = await listing(host, 'Suspended later', 9000, true);
    const archived = await listing(host, 'Archived later', 9100, true);
    await command('POST', `/listings/${suspended}/favourite`, undefined, traveller);
    await command('POST', `/listings/${archived}/favourite`, undefined, traveller);

    await command('POST', `/listings/${suspended}/suspend`, undefined, host);
    await command('POST', `/listings/${archived}/archive`, undefined, host);

    const states = Object.fromEntries((await favourites(traveller)).map(each => [each.id, each.status]));
    expect(states).toEqual({ [suspended]: 'suspended', [archived]: 'archived' });
  });

  it('shows each account its own favourites only', async () => {
    const host = await accountWith('host.own@example.com', ['host']);
    const saver = await accountWith('traveller.saver@example.com', ['traveller']);
    const other = await accountWith('traveller.other@example.com', ['traveller']);
    const id = await listing(host, 'Only for the saver', 9000, true);
    await command('POST', `/listings/${id}/favourite`, undefined, saver);

    expect(await favourites(other)).toEqual([]);
    expect(await favourites(saver)).toHaveLength(1);
  });

  it('answers 401 to a caller nobody signed in', async () => {
    expect((await request('GET', '/favourites')).status).toBe(401);
  });
});
