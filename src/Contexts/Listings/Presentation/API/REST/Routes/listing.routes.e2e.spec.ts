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

const description = {
  title: 'Loft by the canal',
  city: 'Amsterdam',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'flexible',
};

describe('listings', () => {
  let host: string;
  let traveller: string;
  beforeAll(async () => {
    host = await account('host@example.com', ['host']);
    traveller = await account('traveller@example.com', ['traveller']);
  });

  const draft = async (body: unknown = description) => {
    const created = await outcome(await send('POST', '/listings', body, host), host);
    expect(created.status).toBe('SUCCESS');
    return (created.result as { id: string }).id;
  };
  const act = async (id: string, action: string, token = host) =>
    outcome(await send('POST', `/listings/${id}/${action}`, undefined, token), token);

  it('drafts, describes, publishes, suspends, publishes again and archives a listing', async () => {
    const id = await draft();
    const asHost = await read(`/listings/${id}`, host);
    expect(asHost.status).toBe(200);
    expect(await asHost.json()).toEqual({
      id,
      hostId: expect.any(String),
      ...description,
      status: 'draft',
      minNights: 1,
      maxNights: 365,
      touristTax: 0,
      bookingMode: 'instant',
    });
    expect((await read(`/listings/${id}`)).status).toBe(404);
    expect((await read(`/listings/${id}`, traveller)).status).toBe(404);

    const renamed = { ...description, title: 'Canal loft' };
    expect((await outcome(await send('PUT', `/listings/${id}`, renamed, host), host)).status).toBe('SUCCESS');
    expect((await act(id, 'publish')).status).toBe('SUCCESS');
    const anyone = await read(`/listings/${id}`);
    expect(anyone.status).toBe(200);
    expect(await anyone.json()).toMatchObject({ title: 'Canal loft', status: 'published' });

    expect((await act(id, 'suspend')).status).toBe('SUCCESS');
    expect((await read(`/listings/${id}`, traveller)).status).toBe(404);
    expect((await act(id, 'publish')).status).toBe('SUCCESS');
    expect((await act(id, 'archive')).status).toBe('SUCCESS');
    expect((await read(`/listings/${id}`)).status).toBe(404);
    expect(await (await read(`/listings/${id}`, host)).json()).toMatchObject({ status: 'archived' });

    expect((await act(id, 'publish')).error?.type).toBe('ListingIsArchived');
    expect((await outcome(await send('PUT', `/listings/${id}`, description, host), host)).error?.type).toBe(
      'ListingIsArchived',
    );
  });

  it('refuses what the state or the caller does not allow', async () => {
    const id = await draft();
    expect((await act(id, 'suspend')).error?.type).toBe('CannotSuspend');
    expect((await act(id, 'publish', traveller)).error?.type).toBe('NotTheListingHost');
    expect((await act(id, 'publish')).status).toBe('SUCCESS');
    expect((await act(id, 'publish')).error?.type).toBe('CannotPublish');
    expect((await act('no-such-listing', 'publish')).error?.type).toBe('NotFound');
  });

  it('refuses an account that is not a host, and anonymous callers', async () => {
    expect((await outcome(await send('POST', '/listings', description, traveller), traveller)).error?.type).toBe(
      'NotAHost',
    );
    expect((await outcome(await send('POST', '/listings', description))).error?.type).toBe('NotAllowed');
  });

  it.each([
    [{ title: '   ' }, 'InvalidTitle'],
    [{ city: '' }, 'InvalidCity'],
    [{ capacity: 17 }, 'InvalidCapacity'],
    [{ nightlyPrice: 99 }, 'NightlyPriceTooLow'],
    [{ cleaningFee: -1 }, 'InvalidCleaningFee'],
    [{ cancellationPolicy: 'lenient' }, 'UnknownCancellationPolicy'],
  ])('refuses %j as %s', async (change, type) => {
    const refused = await outcome(await send('POST', '/listings', { ...description, ...change }, host), host);
    expect(refused.error?.type).toBe(type);
  });

  it('answers 400 to a body of the wrong shape', async () => {
    expect((await send('POST', '/listings', { ...description, capacity: '4' }, host)).status).toBe(400);
    expect((await send('POST', '/listings', { title: 'Loft' }, host)).status).toBe(400);
  });

  it("lists the host's own listings, whatever their state, the most recently created first", async () => {
    const other = await account('other-host@example.com', ['host', 'traveller']);
    const first = (await outcome(await send('POST', '/listings', description, other), other)).result as { id: string };
    const second = (await outcome(await send('POST', '/listings', description, other), other)).result as { id: string };
    await act(first.id, 'archive', other);

    const mine = await read('/listings/mine', other);
    expect(mine.status).toBe(200);
    const listed = (await mine.json()) as { id: string; status: string }[];
    expect(listed.map(({ id, status }) => [id, status])).toEqual([
      [second.id, 'draft'],
      [first.id, 'archived'],
    ]);
    expect((await read('/listings/mine')).status).toBe(401);
  });
});
