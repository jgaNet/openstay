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

describe("the host's calendar", () => {
  let host: string;
  let stranger: string;
  let listing: string;
  let draft: string;
  const range = (from: string, to: string) => ({ from, to });
  const command = async (method: string, path: string, body: unknown, token: string) =>
    outcome(await send(method, path, body, token), token);
  const calendar = async (id: string, query: string, token?: string) => {
    const response = await read(`/listings/${id}/calendar?${query}`, token);
    return { status: response.status, body: await response.json() };
  };
  const found = async (query: string) =>
    ((await (await read(`/listings?city=Calendarville&${query}`)).json()) as { id: string }[]).map(({ id }) => id);

  beforeAll(async () => {
    host = await account('calendar-host@example.com', ['host']);
    stranger = await account('calendar-stranger@example.com', ['host']);
    const created = async () =>
      ((await command('POST', '/listings', description({ city: 'Calendarville' }), host)).result as { id: string }).id;
    listing = await created();
    draft = await created();
    expect((await command('POST', `/listings/${listing}/publish`, undefined, host)).status).toBe('SUCCESS');
  });

  it('reads every night free until the host blocks some, one per night in date order', async () => {
    const before = await calendar(listing, 'from=2026-12-30&to=2027-01-02');
    expect(before.status).toBe(200);
    expect(before.body).toEqual([
      { date: '2026-12-30', available: true },
      { date: '2026-12-31', available: true },
      { date: '2027-01-01', available: true },
    ]);
  });

  it('blocks the nights up to the night before the end, and frees them the same way', async () => {
    expect((await command('POST', `/listings/${listing}/block`, range('2027-03-01', '2027-03-04'), host)).status).toBe(
      'SUCCESS',
    );
    expect((await calendar(listing, 'from=2027-02-28&to=2027-03-05')).body).toEqual([
      { date: '2027-02-28', available: true },
      { date: '2027-03-01', available: false },
      { date: '2027-03-02', available: false },
      { date: '2027-03-03', available: false },
      { date: '2027-03-04', available: true },
    ]);
    expect(await found('checkIn=2027-02-27&checkOut=2027-03-01')).toEqual([listing]);
    expect(await found('checkIn=2027-02-27&checkOut=2027-03-02')).toEqual([]);

    const freed = await command('POST', `/listings/${listing}/unblock`, range('2027-03-02', '2027-03-06'), host);
    expect(freed.status).toBe('SUCCESS');
    expect(
      (await calendar(listing, 'from=2027-03-01&to=2027-03-04')).body.map(
        ({ available }: { available: boolean }) => available,
      ),
    ).toEqual([false, true, true]);
    // Blocking blocked nights changes nothing, and is no refusal.
    expect((await command('POST', `/listings/${listing}/block`, range('2027-03-01', '2027-03-02'), host)).status).toBe(
      'SUCCESS',
    );
  });

  it.each([
    ['2027-03-01', '2027-03-01', 'EmptyRange'],
    ['2027-01-01', '2028-01-02', 'RangeTooLong'],
    ['2027-02-30', '2027-03-02', 'InvalidDate'],
  ])('refuses blocking %s to %s (%s)', async (from, to, type) => {
    const refused = await command('POST', `/listings/${listing}/block`, range(from, to), host);
    expect([refused.status, refused.error?.type]).toEqual(['ERROR', type]);
  });

  it('lets only the listing host block and free, and refuses a body of the wrong shape', async () => {
    const refused = await command('POST', `/listings/${listing}/block`, range('2027-04-01', '2027-04-02'), stranger);
    expect(refused.error?.type).toBe('NotTheListingHost');
    expect((await send('POST', `/listings/${listing}/block`, range('2027-04-01', '2027-04-02'))).status).toBe(202);
    expect((await send('POST', `/listings/${listing}/unblock`, { from: '2027-04-01' }, host)).status).toBe(400);
  });

  it('shows the calendar to whoever can see the listing', async () => {
    expect((await calendar(draft, 'from=2027-01-01&to=2027-01-02')).status).toBe(404);
    expect((await calendar(draft, 'from=2027-01-01&to=2027-01-02', stranger)).status).toBe(404);
    expect((await calendar(draft, 'from=2027-01-01&to=2027-01-02', host)).status).toBe(200);
    const refused = await calendar(listing, 'from=2027-01-02&to=2027-01-01');
    expect([refused.status, refused.body.type]).toEqual([400, 'EmptyRange']);
  });

  it('sets the stay limits, which the listing shows and search keeps to', async () => {
    expect(await (await read(`/listings/${listing}`)).json()).toMatchObject({ minNights: 1, maxNights: 365 });
    const limits = (minNights: unknown, maxNights: unknown, token = host) =>
      command('PUT', `/listings/${listing}/stay-limits`, { minNights, maxNights }, token);

    expect((await limits(2, 5)).status).toBe('SUCCESS');
    expect(await (await read(`/listings/${listing}`)).json()).toMatchObject({ minNights: 2, maxNights: 5 });
    expect(await found('checkIn=2027-06-01&checkOut=2027-06-02')).toEqual([]);
    expect(await found('checkIn=2027-06-01&checkOut=2027-06-03')).toEqual([listing]);
    expect(await found('checkIn=2027-06-01&checkOut=2027-06-07')).toEqual([]);

    expect((await limits(0, 5)).error?.type).toBe('InvalidStayLimits');
    expect((await limits(1, 366)).error?.type).toBe('InvalidStayLimits');
    expect((await limits(6, 5)).error?.type).toBe('MinNightsAboveMaxNights');
    expect((await limits(1, 5, stranger)).error?.type).toBe('NotTheListingHost');
    expect(
      (await send('PUT', `/listings/${listing}/stay-limits`, { minNights: 'two', maxNights: 5 }, host)).status,
    ).toBe(400);
  });
});
