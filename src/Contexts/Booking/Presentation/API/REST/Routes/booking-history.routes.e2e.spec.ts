import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

// A request expires 2 seconds after it is made here, and the sweep runs every second (storm request-to-book).
const TTL_SECONDS = 2;
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  process.env.BOOKING_REQUEST_TTL_SECONDS = String(TTL_SECONDS);
  process.env.BOOKING_REQUEST_SWEEP_SECONDS = '1';
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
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
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

type Outcome = { status: string; result?: { id: string }; error?: { type: string } };

async function outcome(response: Response, token?: string): Promise<Outcome> {
  expect(response.status).toBe(202);
  const { operationId } = await response.json();
  for (let attempt = 0; attempt < 50; attempt++) {
    const record = await (await read(`/operations/${operationId}`, token)).json();
    if (record.status !== 'PENDING') return record;
    await pause(20);
  }
  throw new Error(`Operation ${operationId} never ended`);
}

async function account(email: string, roles: string[]): Promise<{ token: string; id: string }> {
  await outcome(await send('POST', '/accounts', { email, password: 'correct horse', roles }));
  const login = await send('POST', '/accounts/login', { email, password: 'correct horse' });
  const token = (await login.json()).token;
  const id = (await (await read('/accounts/me', token)).json()).id;
  return { token, id };
}

const inDays = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

type Entry = { status: string; by: string | null; at: string };

describe("a booking's history, and who may contact whom", () => {
  let host: { token: string; id: string };
  let traveller: { token: string; id: string };
  let other: { token: string; id: string };
  let instant: string;
  let onRequest: string;
  const command = async (method: string, path: string, body: unknown, token: string) =>
    outcome(await send(method, path, body, token), token);
  const listing = async (title: string, mode: 'instant' | 'request') => {
    const id = (
      await command(
        'POST',
        '/listings',
        {
          title,
          city: 'Historyville',
          capacity: 3,
          nightlyPrice: 10000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id;
    if (mode === 'request') await command('PUT', `/listings/${id}/booking-mode`, { mode }, host.token);
    await command('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  };
  const book = async (at: string, from: number, to: number) => {
    const quote = await command(
      'POST',
      '/quotes',
      { listingId: at, checkIn: inDays(from), checkOut: inDays(to), guests: 1 },
      traveller.token,
    );
    return (await command('POST', '/bookings', { quoteId: quote.result!.id }, traveller.token)).result!.id;
  };
  const history = async (id: string, token = traveller.token): Promise<Entry[]> =>
    (await read(`/bookings/${id}/history`, token)).json();
  const booking = async (id: string, token = traveller.token) => (await read(`/bookings/${id}`, token)).json();
  const statuses = (entries: Entry[]) => entries.map(({ status, by }) => [status, by]);

  beforeAll(async () => {
    host = await account('history-host@example.com', ['host']);
    traveller = await account('history-traveller@example.com', ['traveller']);
    other = await account('history-other@example.com', ['traveller']);
    instant = await listing('A place booked at once', 'instant');
    onRequest = await listing('A place on request', 'request');
  });

  it('starts a booking confirmed at once with one entry, by nobody; each party then sees the other’s email', async () => {
    const id = await book(instant, 10, 12);
    const entries = await history(id);
    expect(statuses(entries)).toEqual([['confirmed', null]]);
    expect(Number.isNaN(Date.parse(entries[0].at))).toBe(false);
    expect(await history(id, host.token)).toEqual(entries);
    expect((await booking(id)).contact).toEqual({ email: 'history-host@example.com' });
    expect((await booking(id, host.token)).contact).toEqual({ email: 'history-traveller@example.com' });
  });

  it('is read by the traveller and the host only', async () => {
    const id = await book(instant, 14, 15);
    expect((await read(`/bookings/${id}/history`, other.token)).status).toBe(404);
    expect((await read(`/bookings/${id}/history`)).status).toBe(401);
    expect((await read('/bookings/nothing/history', traveller.token)).status).toBe(404);
  });

  it('keeps a request accepted then cancelled in order, with who made each change; the contact stays', async () => {
    const id = await book(onRequest, 20, 22);
    expect(statuses(await history(id))).toEqual([['requested', traveller.id]]);
    expect((await booking(id)).contact ?? null).toBeNull();
    expect((await booking(id, host.token)).contact ?? null).toBeNull();
    await command('POST', `/bookings/${id}/accept`, undefined, host.token);
    expect((await booking(id, host.token)).contact).toEqual({ email: 'history-traveller@example.com' });
    expect((await command('POST', `/bookings/${id}/cancel`, undefined, traveller.token)).status).toBe('SUCCESS');
    const entries = await history(id, host.token);
    expect(statuses(entries)).toEqual([
      ['requested', traveller.id],
      ['confirmed', host.id],
      ['cancelled', traveller.id],
    ]);
    expect(entries.map(({ at }) => at)).toEqual([...entries.map(({ at }) => at)].sort());
    expect((await booking(id)).contact).toEqual({ email: 'history-host@example.com' });
  });

  it('never shows the contact of a request declined', async () => {
    const id = await book(onRequest, 30, 31);
    await command('POST', `/bookings/${id}/decline`, undefined, host.token);
    expect(statuses(await history(id))).toEqual([
      ['requested', traveller.id],
      ['declined', host.id],
    ]);
    expect((await booking(id)).contact ?? null).toBeNull();
  });

  it('says a request expired by nobody, before and after the sweep writes it down, and never shows the contact', async () => {
    const id = await book(onRequest, 40, 41);
    await pause(TTL_SECONDS * 1000 + 100);
    const expected = [
      ['requested', traveller.id],
      ['expired', null],
    ];
    expect(statuses(await history(id))).toEqual(expected);
    await pause(1500);
    expect(statuses(await history(id))).toEqual(expected);
    expect((await booking(id, host.token)).contact ?? null).toBeNull();
  }, 15000);
});
