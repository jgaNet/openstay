import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A host moves the listings they host into an organisation they own: a listing belongs to one organisation at most, and it
 * stays its host's listing. Accounts answers who owns the organisation; Listings decides the move.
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
    ).json()) as {
      status: string;
      result?: { id: string };
    };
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
  return drafted.result!.id;
}

const organisationOf = async (listingId: string, token: string) =>
  (
    (await (await request('GET', `/listings/${listingId}`, undefined, token)).json()) as {
      organisationId: string | null;
    }
  ).organisationId;

describe('Moving a listing into an organisation: POST /v1/listings/{id}/move-to-organisation', () => {
  it('moves the host’s listing into the organisation its owner holds, and the listing and the organisation show it', async () => {
    const host = await account('move-org-1@example.com', ['host']);
    const organisation = (await command('POST', '/organisations', { name: 'Casa Azul' }, host)).result!.id;
    const listing = await draftedListing(host);
    expect(await organisationOf(listing, host)).toBeNull();

    const moved = await command(
      'POST',
      `/listings/${listing}/move-to-organisation`,
      { organisationId: organisation },
      host,
    );
    expect(moved.status).toBe('SUCCESS');

    expect(await organisationOf(listing, host)).toBe(organisation);
    const read = (await (await request('GET', `/organisations/${organisation}`, undefined, host)).json()) as {
      listingIds: string[];
    };
    expect(read.listingIds).toEqual([listing]);
  });

  it('refuses a second organisation for a listing already in one, and an organisation the caller does not own', async () => {
    const host = await account('move-org-2@example.com', ['host']);
    const other = await account('move-org-3@example.com', ['host']);
    const mine = (await command('POST', '/organisations', { name: 'Mine' }, host)).result!.id;
    const theirs = (await command('POST', '/organisations', { name: 'Theirs' }, other)).result!.id;
    const listing = await draftedListing(host);

    expect(
      (await command('POST', `/listings/${listing}/move-to-organisation`, { organisationId: theirs }, host)).status,
    ).toBe('ERROR');
    expect(await organisationOf(listing, host)).toBeNull();

    await command('POST', `/listings/${listing}/move-to-organisation`, { organisationId: mine }, host);
    const again = await command('POST', `/listings/${listing}/move-to-organisation`, { organisationId: theirs }, host);
    expect(again.status).toBe('ERROR');
    expect(await organisationOf(listing, host)).toBe(mine);
  });

  it('refuses a listing that is not the caller’s, and answers a body without the organisation as a 400', async () => {
    const host = await account('move-org-4@example.com', ['host']);
    const other = await account('move-org-5@example.com', ['host']);
    const organisation = (await command('POST', '/organisations', { name: 'Own' }, other)).result!.id;
    const listing = await draftedListing(host);

    expect(
      (await command('POST', `/listings/${listing}/move-to-organisation`, { organisationId: organisation }, host))
        .status,
    ).toBe('ERROR');
    expect((await request('POST', `/listings/${listing}/move-to-organisation`, {}, host)).status).toBe(400);
  });
});
