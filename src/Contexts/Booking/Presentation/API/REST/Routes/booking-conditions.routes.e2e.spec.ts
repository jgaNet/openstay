import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A booking's conditions over HTTP: every version, oldest first. The first is the booking's own, from when it was made,
 * by its traveller; each change of dates adds one, by the traveller who changed them. Read by its traveller, its host and
 * nobody else (anyone else is the same 404 as a booking not there). A version never changes.
 */
type Settled = { status: string; result?: { id: string } };
type Version = {
  version: number;
  since: string;
  by: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: { amount: number }[];
  total: number;
  cancellationPolicy: string;
  houseRules: unknown;
};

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

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as Settled;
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

async function account(email: string, roles: string[]): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

const read = async (path: string, token?: string) => {
  const response = await request('GET', path, undefined, token);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};

const readConditions = async (bookingId: string, token?: string) => {
  const response = await request('GET', `/bookings/${bookingId}/conditions`, undefined, token);
  return { status: response.status, body: (await response.json()) as Version[] | { message: string } };
};

async function listing(token: string, mode: 'instant' | 'request'): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 2000,
        cancellationPolicy: 'flexible',
      },
      token,
    )
  ).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  await command('PUT', `/listings/${id}/booking-mode`, { mode }, token);
  return id;
}

async function book(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
  const accepted = await request('POST', '/bookings', { quoteId }, token);
  expect(accepted.status).toBe(202);
  const operationId = ((await accepted.json()) as { operationId: string }).operationId;
  return (await settled(operationId, token)).result!.id;
}

describe("A booking's conditions", () => {
  it('of a booking confirmed at once: its own first version, made by its traveller at the time it was made', async () => {
    const host = await account('conditions-instant-host@example.com', ['host']);
    const traveller = await account('conditions-instant-traveller@example.com', ['traveller']);
    const id = await listing(host.token, 'instant');
    const before = Date.now();
    const bookingId = await book(traveller.token, id, '2027-07-02', '2027-07-05');

    const { status, body } = await readConditions(bookingId, traveller.token);
    expect(status).toBe(200);
    const versions = body as Version[];
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({
      version: 1,
      by: traveller.id,
      checkIn: '2027-07-02',
      checkOut: '2027-07-05',
      guests: 2,
      cancellationPolicy: 'flexible',
    });
    expect(Date.parse(versions[0].since)).toBeGreaterThanOrEqual(before - 1000);
    expect(versions[0].total).toBe(versions[0].lines.reduce((sum, line) => sum + line.amount, 0));
    expect((await read(`/bookings/${bookingId}`, traveller.token)).body).toMatchObject({ total: versions[0].total });
  });

  it('gains one version with each change of dates, by the traveller who changed them; the first is kept as it was', async () => {
    const host = await account('conditions-change-host@example.com', ['host']);
    const traveller = await account('conditions-change-traveller@example.com', ['traveller']);
    const id = await listing(host.token, 'instant');
    const bookingId = await book(traveller.token, id, '2027-08-02', '2027-08-05');
    const first = ((await readConditions(bookingId, traveller.token)).body as Version[])[0];

    const changed = await command(
      'POST',
      `/bookings/${bookingId}/change-dates`,
      { checkIn: '2027-08-10', checkOut: '2027-08-12' },
      traveller.token,
    );
    expect(changed.status).toBe('SUCCESS');

    const versions = (await readConditions(bookingId, host.token)).body as Version[];
    expect(versions.map(v => [v.version, v.by, v.checkIn, v.checkOut])).toEqual([
      [1, traveller.id, '2027-08-02', '2027-08-05'],
      [2, traveller.id, '2027-08-10', '2027-08-12'],
    ]);
    expect(versions[0]).toEqual(first);
    expect(Date.parse(versions[1].since)).toBeGreaterThanOrEqual(Date.parse(versions[0].since));
  });

  it('of a request accepted by its host: still the first version only, the acceptance adds none', async () => {
    const host = await account('conditions-accept-host@example.com', ['host']);
    const traveller = await account('conditions-accept-traveller@example.com', ['traveller']);
    const id = await listing(host.token, 'request');
    const bookingId = await book(traveller.token, id, '2027-09-02', '2027-09-05');

    await command('POST', `/bookings/${bookingId}/accept`, undefined, host.token);

    const versions = (await readConditions(bookingId, traveller.token)).body as Version[];
    expect(versions.map(v => [v.version, v.by])).toEqual([[1, traveller.id]]);
  });

  it('is read by its traveller and its host alone: anyone else, and a signed-out caller, get the refusal of a booking not there', async () => {
    const host = await account('conditions-private-host@example.com', ['host']);
    const traveller = await account('conditions-private-traveller@example.com', ['traveller']);
    const stranger = await account('conditions-private-stranger@example.com', ['traveller']);
    const id = await listing(host.token, 'instant');
    const bookingId = await book(traveller.token, id, '2027-06-02', '2027-06-05');

    expect((await readConditions(bookingId, stranger.token)).status).toBe(404);
    expect((await readConditions(bookingId, stranger.token)).body).toEqual({ message: 'Booking not found' });
    expect((await readConditions('no-such-booking', traveller.token)).status).toBe(404);
    expect((await readConditions(bookingId)).status).toBe(401);
  });
});
