import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The search over HTTP, as a traveller sees it: anyone may search, signed in or not. The listings a host publishes
 * are made by the listings API, as any client makes them; the search answers at once.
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

/** Follows an operation to its outcome, as the one who sent it may. */
async function settled(operationId: string, token?: string): Promise<{ status: string; result?: { id: string } }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as { status: string; result?: { id: string } };
    if (record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

/** Sends a command and follows it to its outcome, which must be a success. */
async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  const record = await settled(((await accepted.json()) as { operationId: string }).operationId, token);
  expect(record.status).toBe('SUCCESS');
  return record;
}

async function host(email: string): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['host'] });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

/** Drafts a listing, and publishes it unless `published` is false. Returns its id. */
async function listing(
  token: string,
  overrides: { city?: string; capacity?: number; nightlyPrice?: number; published?: boolean } = {},
): Promise<string> {
  const drafted = await command(
    'POST',
    '/listings',
    {
      title: 'A place',
      city: overrides.city ?? 'Lisbon',
      capacity: overrides.capacity ?? 2,
      nightlyPrice: overrides.nightlyPrice ?? 10000,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
    },
    token,
  );
  const id = drafted.result!.id;
  if (overrides.published !== false) await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

async function search(query: string) {
  return request('GET', `/listings${query}`);
}

describe('GET /listings', () => {
  let token: string;
  let cheap: string;
  let dear: string;
  let porto: string;
  let suspended: string;
  let draft: string;
  beforeAll(async () => {
    token = await host('search-host@example.com');
    dear = await listing(token, { nightlyPrice: 15000 });
    cheap = await listing(token, { nightlyPrice: 9000, capacity: 4 });
    porto = await listing(token, { city: 'Porto', nightlyPrice: 5000 });
    suspended = await listing(token, { nightlyPrice: 5000 });
    await command('POST', `/listings/${suspended}/suspend`, undefined, token);
    draft = await listing(token, { nightlyPrice: 5000, published: false });
  });

  it('finds the published listings of the city, cheapest first, whatever the case of the city', async () => {
    const response = await search('?city=LISBON');
    expect(response.status).toBe(200);
    const found = (await response.json()) as { id: string }[];
    expect(found.map(each => each.id)).toEqual([cheap, dear]);
    expect(found).not.toContainEqual(expect.objectContaining({ id: suspended }));
    expect(found).not.toContainEqual(expect.objectContaining({ id: draft }));
    expect(found.map(each => each.id)).not.toContain(porto);
  });

  it('answers each listing with the fields a search shows', async () => {
    const found = (await (await search('?city=Lisbon')).json()) as Record<string, unknown>[];
    expect(Object.keys(found[0]).sort()).toEqual(
      [
        'cancellationPolicy',
        'capacity',
        'city',
        'cleaningFee',
        'hostId',
        'id',
        'nightlyPrice',
        'status',
        'title',
      ].sort(),
    );
    expect(found[0]).toMatchObject({ city: 'Lisbon', status: 'published', nightlyPrice: 9000 });
  });

  it('keeps the listings that take the guests, one guest when none is given', async () => {
    const twoGuests = (await (await search('?city=Lisbon&guests=3')).json()) as { id: string }[];
    expect(twoGuests.map(each => each.id)).toEqual([cheap]);
    const oneGuest = (await (await search('?city=Lisbon')).json()) as { id: string }[];
    expect(oneGuest.map(each => each.id)).toEqual([cheap, dear]);
  });

  it('answers the same listings for a stay of nights, while no night is blocked', async () => {
    const stay = (await (await search('?city=Lisbon&checkIn=2027-03-01&checkOut=2027-03-04')).json()) as {
      id: string;
    }[];
    expect(stay.map(each => each.id)).toEqual([cheap, dear]);
  });

  it.each([
    ['no city', '?guests=2'],
    ['a check-in without a check-out', '?city=Lisbon&checkIn=2027-03-01'],
    ['a check-out without a check-in', '?city=Lisbon&checkOut=2027-03-04'],
    ['a check-out on the check-in', '?city=Lisbon&checkIn=2027-03-01&checkOut=2027-03-01'],
    ['no guests', '?city=Lisbon&guests=0'],
    ['a fraction of a guest', '?city=Lisbon&guests=1.5'],
  ])('refuses a search with %s as a 400', async (_, query) => {
    const response = await search(query);
    expect(response.status).toBe(400);
    expect(((await response.json()) as { message: string }).message).toEqual(expect.any(String));
  });
});
