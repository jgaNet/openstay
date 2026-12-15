import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A cancellation over HTTP: the traveller who made a confirmed booking or the host of its listing cancels it, once; the
 * booking reads as cancelled, with who cancelled it, when, and what is owed back (never refunded); its nights are free
 * again for anyone; and anyone else, or a request still waiting, is refused.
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

type Settled = { status: string; result?: { id: string } };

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

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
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

const listingBody = {
  title: 'A place',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 2000,
  cancellationPolicy: 'moderate',
};

async function listing(token: string, mode?: 'instant' | 'request'): Promise<string> {
  const id = (await command('POST', '/listings', listingBody, token)).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  if (mode) await command('PUT', `/listings/${id}/booking-mode`, { mode }, token);
  return id;
}

// Check-in in 2027: more than seven days away from any day these tests run on, so the policy's full share applies.
const quote = async (token: string, listingId: string, checkIn = '2027-05-02', checkOut = '2027-05-05') =>
  (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;

const book = (token: string, quoteId: string) => command('POST', '/bookings', { quoteId }, token);

const cancel = (bookingId: string, token?: string) =>
  request('POST', `/bookings/${bookingId}/cancel`, undefined, token);

const read = async (path: string, token?: string) => {
  const response = await request('GET', path, undefined, token);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};

describe('A cancellation', () => {
  it('is made by the traveller, reads as cancelled with what is owed back, and frees the nights for anyone', async () => {
    const host = await account('host-cancel-1@example.com', ['host']);
    const traveller = await account('traveller-cancel-1@example.com', ['traveller']);
    const another = await account('another-cancel-1@example.com', ['traveller']);
    const id = await listing(host);
    const bookingId = (await book(traveller, await quote(traveller, id))).result!.id;

    const accepted = await cancel(bookingId, traveller);
    expect(accepted.status).toBe(202);
    expect((await settled(((await accepted.json()) as { operationId: string }).operationId, traveller)).status).toBe(
      'SUCCESS',
    );

    const seen = await read(`/bookings/${bookingId}`, traveller);
    expect(seen.status).toBe(200);
    expect(seen.body).toMatchObject({
      status: 'cancelled',
      total: 32000,
      cancellation: { by: 'traveller', refundable: 32000 },
      refund: { amount: 32000, status: 'owed' },
    });
    expect(typeof (seen.body.cancellation as { at: string }).at).toBe('string');
    // Never paid: the parties never read each other's email, cancelled or not.
    expect((await read(`/bookings/${bookingId}`, host)).body).toEqual({
      ...seen.body,
      cancellationNow: { by: 'host', refundable: 32000 },
      digest: expect.any(String),
    });

    // The nights are free again: another traveller books them.
    expect((await book(another, await quote(another, id))).status).toBe('SUCCESS');
  });

  it('is made by the host, who refunds everything', async () => {
    const host = await account('host-cancel-2@example.com', ['host']);
    const traveller = await account('traveller-cancel-2@example.com', ['traveller']);
    const id = await listing(host);
    const bookingId = (await book(traveller, await quote(traveller, id))).result!.id;

    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, host)).status).toBe('SUCCESS');
    expect((await read(`/bookings/${bookingId}`, traveller)).body).toMatchObject({
      status: 'cancelled',
      cancellation: { by: 'host', refundable: 32000 },
      refund: { amount: 32000, status: 'owed' },
    });
  });

  it('is refused for anyone else, a second time, and a request still waiting for its host', async () => {
    const host = await account('host-cancel-3@example.com', ['host']);
    const traveller = await account('traveller-cancel-3@example.com', ['traveller']);
    const stranger = await account('stranger-cancel-3@example.com', ['traveller']);
    const id = await listing(host);
    const bookingId = (await book(traveller, await quote(traveller, id))).result!.id;

    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, stranger)).status).not.toBe('SUCCESS');
    expect((await read(`/bookings/${bookingId}`, traveller)).body).toMatchObject({ status: 'confirmed' });

    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe('SUCCESS');
    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).not.toBe('SUCCESS');

    const requestedId = await listing(host, 'request');
    const waiting = (await book(traveller, await quote(traveller, requestedId, '2027-06-02', '2027-06-05'))).result!.id;
    expect((await command('POST', `/bookings/${waiting}/cancel`, undefined, traveller)).status).not.toBe('SUCCESS');
    expect((await read(`/bookings/${waiting}`, traveller)).body).toMatchObject({ status: 'requested' });
  });

  it('needs a signed-in caller', async () => {
    const response = await cancel('no-such-booking');
    expect(response.status).toBe(401);
  });
});
