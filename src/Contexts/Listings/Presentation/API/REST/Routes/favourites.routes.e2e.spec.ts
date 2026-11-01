import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * Favourites over HTTP, as a traveller and a host speak them: only a published listing can be saved, saving twice or
 * removing what is not saved changes nothing, the list is the caller's own and the most recently saved first, and a
 * listing that is suspended or archived after it was saved stays in the list with its state.
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-favourites-')), 'openstay.sqlite');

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
const CABIN = { ...LOFT, title: 'Pine cabin', city: 'Porto', nightlyPrice: 9000 };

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

/** Reads an operation until it has an outcome. */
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

async function accountWith(email: string, roles: string[]): Promise<string> {
  const done = await command('POST', '/accounts', { email, password: 'correct horse', roles });
  expect(done.status).toBe('SUCCESS');
  const { token } = await (await call('POST', '/accounts/login', { email, password: 'correct horse' })).json();
  return token;
}

async function listingOf(token: string, terms: typeof LOFT, publish: boolean): Promise<string> {
  const drafted = await command('POST', '/listings', terms, token);
  expect(drafted.status).toBe('SUCCESS');
  const id = drafted.result as string;
  if (publish) expect((await command('POST', `/listings/${id}/publish`, undefined, token)).status).toBe('SUCCESS');
  return id;
}

const favourites = (token?: string) => call('GET', '/favourites', undefined, token);
const listedIds = async (token: string) =>
  ((await (await favourites(token)).json()) as { id: string }[]).map(f => f.id);

describe('favourites', () => {
  let host: string;
  let ana: string;
  let ben: string;
  let loft: string;
  let cabin: string;
  let draft: string;

  beforeAll(async () => {
    host = await accountWith('mara.host@example.org', ['host']);
    ana = await accountWith('ana.traveller@example.org', ['traveller']);
    ben = await accountWith('ben.traveller@example.org', ['traveller']);
    loft = await listingOf(host, LOFT, true);
    cabin = await listingOf(host, CABIN, true);
    draft = await listingOf(host, LOFT, false);
  });

  it('is answered to a signed-out caller: a save is refused, and the list is 401', async () => {
    expect((await command('POST', `/listings/${loft}/favourite`)).status).toBe('ERROR');
    expect((await favourites()).status).toBe(401);
  });

  it('saves a published listing, which the list then shows as it is', async () => {
    expect((await command('POST', `/listings/${loft}/favourite`, undefined, ana)).status).toBe('SUCCESS');

    const list = await (await favourites(ana)).json();
    expect(list).toEqual([
      { id: loft, title: 'Canal-side loft', city: 'Lisbon', nightlyPrice: 12000, status: 'published' },
    ]);
  });

  it('changes nothing when a listing already saved is saved again', async () => {
    expect((await command('POST', `/listings/${loft}/favourite`, undefined, ana)).status).toBe('SUCCESS');
    expect(await listedIds(ana)).toEqual([loft]);
  });

  it('refuses a draft to anyone: the host is told it is not published, another account finds nothing', async () => {
    expect((await command('POST', `/listings/${draft}/favourite`, undefined, host)).status).toBe('ERROR');
    expect((await command('POST', `/listings/${draft}/favourite`, undefined, ben)).status).toBe('ERROR');
    expect(await listedIds(ben)).toEqual([]);
  });

  it('refuses a listing that does not exist', async () => {
    expect(
      (await command('POST', '/listings/00000000-0000-4000-8000-000000000000/favourite', undefined, ben)).status,
    ).toBe('ERROR');
  });

  it('lists the most recently saved first', async () => {
    expect((await command('POST', `/listings/${cabin}/favourite`, undefined, ana)).status).toBe('SUCCESS');
    expect(await listedIds(ana)).toEqual([cabin, loft]);
  });

  it('keeps a listing suspended after it was saved in the list, with its state', async () => {
    expect((await command('POST', `/listings/${loft}/suspend`, undefined, host)).status).toBe('SUCCESS');

    const list = await (await favourites(ana)).json();
    expect(list.map((f: { id: string; status: string }) => [f.id, f.status])).toEqual([
      [cabin, 'published'],
      [loft, 'suspended'],
    ]);
  });

  it('refuses a suspended listing to a traveller who has not saved it, and keeps the saved one as it was', async () => {
    expect((await command('POST', `/listings/${loft}/favourite`, undefined, ben)).status).toBe('ERROR');
    expect((await command('POST', `/listings/${loft}/favourite`, undefined, ana)).status).toBe('SUCCESS');
    expect(await listedIds(ana)).toEqual([cabin, loft]);
  });

  it('removes a listing, suspended or not, and changes nothing when it is not saved', async () => {
    expect((await command('POST', `/listings/${loft}/unfavourite`, undefined, ana)).status).toBe('SUCCESS');
    expect(await listedIds(ana)).toEqual([cabin]);

    expect((await command('POST', `/listings/${loft}/unfavourite`, undefined, ana)).status).toBe('SUCCESS');
    expect(await listedIds(ana)).toEqual([cabin]);
  });

  it('shows each account its own favourites only', async () => {
    expect(await listedIds(ben)).toEqual([]);
    expect(await listedIds(ana)).toEqual([cabin]);
  });

  it('shows an archived listing saved earlier, with its state', async () => {
    expect((await command('POST', `/listings/${cabin}/archive`, undefined, host)).status).toBe('SUCCESS');

    const list = await (await favourites(ana)).json();
    expect(list).toEqual([expect.objectContaining({ id: cabin, status: 'archived' })]);
  });
});
