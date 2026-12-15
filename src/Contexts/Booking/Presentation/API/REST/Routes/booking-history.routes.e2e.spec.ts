import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A booking's history over HTTP: every change of its state, oldest first, with the account that made it or null when
 * nobody did, read by its traveller and its host alone. Each party reads the other's email once the booking is confirmed and
 * its payment paid or declared, and still once it is cancelled; before that, and for a request declined, there is none.
 */
type Settled = { status: string; result?: { id: string } };
type Entry = { status: string; by: string | null; at: string };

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

/** Signs an account up and in; answers its token and its id. */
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

const readHistory = async (bookingId: string, token?: string) => {
  const response = await request('GET', `/bookings/${bookingId}/history`, undefined, token);
  return { status: response.status, body: (await response.json()) as Entry[] | { message: string } };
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

async function quote(token: string, listingId: string, checkIn: string, checkOut: string) {
  return (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
}

async function book(token: string, quoteId: string): Promise<string> {
  const accepted = await request('POST', '/bookings', { quoteId }, token);
  expect(accepted.status).toBe(202);
  const operationId = ((await accepted.json()) as { operationId: string }).operationId;
  return (await settled(operationId, token)).result!.id;
}

describe('A booking history', () => {
  it("of a booking confirmed at once has one entry, confirmed, made by nobody; its parties read each other's email once it is paid", async () => {
    const host = await account('history-instant-host@example.com', ['host']);
    const traveller = await account('history-instant-traveller@example.com', ['traveller']);
    const id = await listing(host.token, 'instant');
    const bookingId = await book(traveller.token, await quote(traveller.token, id, '2027-07-02', '2027-07-05'));

    const history = await readHistory(bookingId, traveller.token);
    expect(history.status).toBe(200);
    expect(history.body).toEqual([expect.objectContaining({ status: 'confirmed', by: null })]);

    // Confirmed but not paid: booking at once must not be a way to collect the host's address.
    expect((await read(`/bookings/${bookingId}`, traveller.token)).body).not.toHaveProperty('contact');
    expect((await read(`/bookings/${bookingId}`, host.token)).body).not.toHaveProperty('contact');
    await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, host.token);

    expect((await read(`/bookings/${bookingId}`, traveller.token)).body).toMatchObject({
      status: 'confirmed',
      contact: { email: 'history-instant-host@example.com' },
    });
    expect((await read(`/bookings/${bookingId}`, host.token)).body).toMatchObject({
      contact: { email: 'history-instant-traveller@example.com' },
    });
  });

  it('of a request accepted by its host: requested by the traveller, then confirmed by the host; contact only once confirmed and paid', async () => {
    const host = await account('history-accept-host@example.com', ['host']);
    const traveller = await account('history-accept-traveller@example.com', ['traveller']);
    const id = await listing(host.token, 'request');
    const bookingId = await book(traveller.token, await quote(traveller.token, id, '2027-08-02', '2027-08-05'));

    expect((await readHistory(bookingId, traveller.token)).body).toEqual([
      expect.objectContaining({ status: 'requested', by: traveller.id }),
    ]);
    expect((await read(`/bookings/${bookingId}`, traveller.token)).body).not.toHaveProperty('contact');
    expect((await read(`/bookings/${bookingId}`, host.token)).body).not.toHaveProperty('contact');

    await command('POST', `/bookings/${bookingId}/accept`, undefined, host.token);

    const history = (await readHistory(bookingId, host.token)).body as Entry[];
    expect(history.map(entry => [entry.status, entry.by])).toEqual([
      ['requested', traveller.id],
      ['confirmed', host.id],
    ]);
    expect(Date.parse(history[1].at)).toBeGreaterThanOrEqual(Date.parse(history[0].at));
    expect((await read(`/bookings/${bookingId}`, traveller.token)).body).not.toHaveProperty('contact');
    await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, host.token);
    expect((await read(`/bookings/${bookingId}`, traveller.token)).body).toMatchObject({
      contact: { email: 'history-accept-host@example.com' },
    });
  });

  it('of a request declined by its host ends with the decline, by the host, and never shows contact details', async () => {
    const host = await account('history-decline-host@example.com', ['host']);
    const traveller = await account('history-decline-traveller@example.com', ['traveller']);
    const id = await listing(host.token, 'request');
    const bookingId = await book(traveller.token, await quote(traveller.token, id, '2027-09-02', '2027-09-05'));

    await command('POST', `/bookings/${bookingId}/decline`, undefined, host.token);

    const history = (await readHistory(bookingId, traveller.token)).body as Entry[];
    expect(history.map(entry => [entry.status, entry.by])).toEqual([
      ['requested', traveller.id],
      ['declined', host.id],
    ]);
    expect((await read(`/bookings/${bookingId}`, traveller.token)).body).not.toHaveProperty('contact');
  });

  it('of a cancelled booking keeps the confirmation and the cancellation, and still shows contact details once it was paid', async () => {
    const host = await account('history-cancel-host@example.com', ['host']);
    const traveller = await account('history-cancel-traveller@example.com', ['traveller']);
    const id = await listing(host.token, 'instant');
    const bookingId = await book(traveller.token, await quote(traveller.token, id, '2027-10-02', '2027-10-05'));
    await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, host.token);

    await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller.token);

    const history = (await readHistory(bookingId, host.token)).body as Entry[];
    expect(history.map(entry => [entry.status, entry.by])).toEqual([
      ['confirmed', null],
      ['cancelled', traveller.id],
    ]);
    expect((await read(`/bookings/${bookingId}`, host.token)).body).toMatchObject({
      status: 'cancelled',
      contact: { email: 'history-cancel-traveller@example.com' },
    });
  });

  it('is read by its traveller and its host alone: anyone else, and a signed-out caller, get the same refusal as a booking not there', async () => {
    const host = await account('history-private-host@example.com', ['host']);
    const traveller = await account('history-private-traveller@example.com', ['traveller']);
    const stranger = await account('history-private-stranger@example.com', ['traveller']);
    const id = await listing(host.token, 'instant');
    const bookingId = await book(traveller.token, await quote(traveller.token, id, '2027-06-02', '2027-06-05'));

    expect((await readHistory(bookingId, stranger.token)).status).toBe(404);
    expect((await readHistory(bookingId, stranger.token)).body).toEqual({ message: 'Booking not found' });
    expect((await readHistory('no-such-booking', traveller.token)).status).toBe(404);
    expect((await readHistory(bookingId)).status).toBe(401);
  });
});
