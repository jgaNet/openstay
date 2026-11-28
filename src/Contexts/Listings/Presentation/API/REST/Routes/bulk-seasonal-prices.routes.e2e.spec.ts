import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A host sets one seasonal price on several of their listings in one request: every listing named takes it, or none does.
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

/** Drafts a published listing in Porto, which takes two guests, and returns its id. */
async function draftedListing(token: string): Promise<string> {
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
    token,
  );
  const id = drafted.result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

const prices = async (id: string, from: string, to: string) =>
  (await (await request('GET', `/listings/${id}/prices?from=${from}&to=${to}`)).json()) as {
    date: string;
    nightlyPrice: number;
  }[];

/** An organisation of the owner's, with a listing moved into it and published, and returns the listing's id. */
async function organisationListing(owner: string, organisationId: string): Promise<string> {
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
  const id = drafted.result!.id;
  await command('POST', `/listings/${id}/move-to-organisation`, { organisationId }, owner);
  await command('POST', `/listings/${id}/publish`, undefined, owner);
  return id;
}

describe('Bulk seasonal prices: POST /v1/hosts/me/seasonal-prices', () => {
  it('sets the same season on every listing named, in one request', async () => {
    const host = await account('bulk-seasons-1@example.com', ['host']);
    const first = await draftedListing(host);
    const second = await draftedListing(host);

    const outcome = await command(
      'POST',
      '/hosts/me/seasonal-prices',
      { listingIds: [first, second], from: '2027-07-01', to: '2027-07-03', nightlyPrice: 20000 },
      host,
    );
    expect(outcome.status).toBe('SUCCESS');

    for (const id of [first, second]) {
      expect((await prices(id, '2027-07-01', '2027-07-03')).map(night => night.nightlyPrice)).toEqual([20000, 20000]);
    }
  });

  it('sets no season when one listing is not the caller’s, or does not exist', async () => {
    const host = await account('bulk-seasons-2@example.com', ['host']);
    const other = await account('bulk-seasons-3@example.com', ['host']);
    const mine = await draftedListing(host);
    const theirs = await draftedListing(other);

    expect(
      (
        await command(
          'POST',
          '/hosts/me/seasonal-prices',
          { listingIds: [mine, theirs], from: '2027-08-01', to: '2027-08-02', nightlyPrice: 30000 },
          host,
        )
      ).status,
    ).toBe('ERROR');
    expect(
      (
        await command(
          'POST',
          '/hosts/me/seasonal-prices',
          { listingIds: [mine, 'no-such-listing'], from: '2027-08-01', to: '2027-08-02', nightlyPrice: 30000 },
          host,
        )
      ).status,
    ).toBe('ERROR');

    expect((await prices(mine, '2027-08-01', '2027-08-02'))[0].nightlyPrice).toBe(10000);
  });

  it('sets no season when the caller is a manager of the organisation the listings are in; the manager sets each through its own route', async () => {
    const owner = await account('bulk-seasons-4@example.com', ['host']);
    const manager = await account('bulk-seasons-5@example.com', ['traveller']);
    const organisationId = (await command('POST', '/organisations', { name: 'Casa Azul' }, owner)).result!.id;
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'bulk-seasons-5@example.com', role: 'manager' },
      owner,
    );
    const first = await organisationListing(owner, organisationId);
    const second = await organisationListing(owner, organisationId);

    const refused = await command(
      'POST',
      '/hosts/me/seasonal-prices',
      { listingIds: [first, second], from: '2027-09-01', to: '2027-09-02', nightlyPrice: 30000 },
      manager,
    );
    expect(refused.status).toBe('ERROR');
    expect((await prices(first, '2027-09-01', '2027-09-02'))[0].nightlyPrice).toBe(10000);
    expect((await prices(second, '2027-09-01', '2027-09-02'))[0].nightlyPrice).toBe(10000);

    const own = await command(
      'POST',
      `/listings/${first}/seasonal-prices`,
      { from: '2027-09-01', to: '2027-09-02', nightlyPrice: 30000 },
      manager,
    );
    expect(own.status).toBe('SUCCESS');
    expect((await prices(first, '2027-09-01', '2027-09-02'))[0].nightlyPrice).toBe(30000);
  });
});
