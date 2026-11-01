import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const send = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
const read = (path: string, token?: string) => send('GET', path, undefined, token);

type Outcome = { status: string; result?: unknown; error?: { type: string } };

/** Follows an operation to its outcome, as a client does. */
async function outcome(response: Response, token?: string): Promise<Outcome> {
  expect(response.status).toBe(202);
  const { operationId } = await response.json();
  for (let attempt = 0; attempt < 50; attempt++) {
    const record = await (await read(`/operations/${operationId}`, token)).json();
    if (record.status !== 'PENDING') return record;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error(`Operation ${operationId} never ended`);
}

async function account(email: string, roles: string[]): Promise<string> {
  await outcome(await send('POST', '/accounts', { email, password: 'correct horse', roles }));
  const login = await send('POST', '/accounts/login', { email, password: 'correct horse' });
  return (await login.json()).token;
}

const description = (change: object = {}) => ({
  title: 'A place',
  city: 'Utrecht',
  capacity: 4,
  nightlyPrice: 10000,
  cleaningFee: 2500,
  cancellationPolicy: 'flexible',
  ...change,
});

describe('search', () => {
  let host: string;
  const draft = async (change: object = {}) => {
    const created = await outcome(await send('POST', '/listings', description(change), host), host);
    return (created.result as { id: string }).id;
  };
  const act = async (id: string, action: string) =>
    expect((await outcome(await send('POST', `/listings/${id}/${action}`, undefined, host), host)).status).toBe(
      'SUCCESS',
    );
  const search = async (query: string) => {
    const response = await read(`/listings?${query}`);
    return { status: response.status, body: await response.json() };
  };
  const ids = async (query: string) => ((await search(query)).body as { id: string }[]).map(({ id }) => id);

  let cheap: string, first: string, second: string, small: string;
  beforeAll(async () => {
    host = await account('search-host@example.com', ['host']);
    first = await draft();
    second = await draft();
    cheap = await draft({ nightlyPrice: 8000 });
    small = await draft({ capacity: 2, nightlyPrice: 5000 });
    await draft({ nightlyPrice: 100 }); // a draft, never found
    const suspended = await draft({ nightlyPrice: 100 });
    const archived = await draft({ nightlyPrice: 100 });
    for (const id of [first, second, cheap, small, suspended, archived]) await act(id, 'publish');
    await act(suspended, 'suspend');
    await act(archived, 'archive');
  });

  it('finds the published listings of the city, whatever its case, cheapest first, then first published', async () => {
    const found = await search('city=uTRECHT');
    expect(found.status).toBe(200);
    expect(found.body.map(({ id }: { id: string }) => id)).toEqual([small, cheap, first, second]);
    expect(found.body[0]).toEqual({
      id: small,
      hostId: expect.any(String),
      ...description({ capacity: 2, nightlyPrice: 5000 }),
      status: 'published',
    });
  });

  it('keeps only the listings that take the guests, and finds them for a stay', async () => {
    expect(await ids('city=Utrecht&guests=3')).toEqual([cheap, first, second]);
    expect(await ids('city=Utrecht&checkIn=2026-12-01&checkOut=2026-12-04&guests=4')).toEqual([cheap, first, second]);
    expect(await ids('city=Nowhere')).toEqual([]);
  });

  it.each([
    ['', 'MissingCity'],
    ['city=Utrecht&checkIn=2026-12-01', 'IncompleteStay'],
    ['city=Utrecht&checkOut=2026-12-01', 'IncompleteStay'],
    ['city=Utrecht&checkIn=2026-12-01&checkOut=2026-12-01', 'EmptyStay'],
    ['city=Utrecht&guests=0', 'InvalidGuests'],
  ])('refuses "%s" with 400 (%s)', async (query, type) => {
    const refused = await search(query);
    expect(refused.status).toBe(400);
    expect(refused.body.type).toBe(type);
  });

  it('refuses a number of guests that is not a number', async () => {
    const refused = await search('city=Utrecht&guests=many');
    expect([refused.status, refused.body.type]).toEqual([400, 'InvalidGuests']);
  });
});
