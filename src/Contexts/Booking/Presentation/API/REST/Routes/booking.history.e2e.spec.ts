import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * A booking's history and the contact details of its parties, over HTTP (ADR 10): each change of a booking's state, with who made
 * it and when, oldest first, to its traveller and its host; and each party's email to the other, once the booking was confirmed.
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-history-')), 'openstay.sqlite');

beforeAll(() => freezeClockAt('2098-12-15T10:00:00.000Z'));
afterAll(() => releaseClock());

beforeAll(async () => {
  process.env.DATABASE_PATH = databasePath;
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const STAY = { checkIn: '2099-10-02', checkOut: '2099-10-04' };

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

async function command(method: string, path: string, body?: unknown, token?: string) {
  const response = await call(method, path, body, token);
  expect(response.status).toBe(202);
  return outcome((await response.json()).operationId, token);
}

/** An account: its token, and its id as it reads it at GET /accounts/me. */
async function accountWith(email: string, roles: string[]): Promise<{ token: string; id: string; email: string }> {
  expect((await command('POST', '/accounts', { email, password: 'correct horse', roles })).status).toBe('SUCCESS');
  const { token } = await (await call('POST', '/accounts/login', { email, password: 'correct horse' })).json();
  const me = await (await call('GET', '/accounts/me', undefined, token)).json();
  return { token, id: me.id, email };
}

async function listing(host: string, { mode }: { mode?: 'request' } = {}): Promise<string> {
  const done = await command(
    'POST',
    '/listings',
    {
      title: 'Harbour flat',
      city: 'Lisbon',
      capacity: 4,
      nightlyPrice: 12000,
      cleaningFee: 3000,
      cancellationPolicy: 'flexible',
    },
    host,
  );
  const id = done.result as string;
  expect((await command('POST', `/listings/${id}/publish`, undefined, host)).status).toBe('SUCCESS');
  if (mode) expect((await command('PUT', `/listings/${id}/booking-mode`, { mode }, host)).status).toBe('SUCCESS');
  return id;
}

/** A traveller books the stay: the booking's id, as the operation answers it. */
async function book(traveller: string, listingId: string): Promise<string> {
  const quoted = await command('POST', '/quotes', { listingId, ...STAY, guests: 2 }, traveller);
  expect(quoted.status).toBe('SUCCESS');
  const booked = await command('POST', '/bookings', { quoteId: quoted.result }, traveller);
  expect(booked.status).toBe('SUCCESS');
  return booked.result as string;
}

const readBooking = async (id: string, token: string) =>
  (await call('GET', `/bookings/${id}`, undefined, token)).json();
const readHistory = async (id: string, token: string) =>
  (await call('GET', `/bookings/${id}/history`, undefined, token)).json();

describe("a booking's history and contacts", () => {
  let host: { token: string; id: string; email: string };
  let traveller: { token: string; id: string; email: string };
  let stranger: { token: string; id: string; email: string };

  beforeAll(async () => {
    host = await accountWith('ines.history@example.org', ['host']);
    traveller = await accountWith('tomas.history@example.org', ['traveller']);
    stranger = await accountWith('rita.history@example.org', ['traveller']);
  });

  it('shows an instant booking as confirmed by nobody, and gives each party the other’s email at once', async () => {
    const booking = await book(traveller.token, await listing(host.token));

    const history = await readHistory(booking, traveller.token);
    expect(history).toEqual([{ status: 'confirmed', by: null, at: expect.any(String) }]);
    expect(await readHistory(booking, host.token)).toEqual(history);

    expect((await readBooking(booking, traveller.token)).contact).toEqual({ email: host.email });
    expect((await readBooking(booking, host.token)).contact).toEqual({ email: traveller.email });
  });

  it('keeps a request as requested by its traveller, then confirmed by its host, and shares no contact until then', async () => {
    const booking = await book(traveller.token, await listing(host.token, { mode: 'request' }));

    const waiting = await readBooking(booking, traveller.token);
    expect(waiting.status).toBe('requested');
    expect(waiting.contact).toBeUndefined();
    expect(await readHistory(booking, traveller.token)).toEqual([
      { status: 'requested', by: traveller.id, at: expect.any(String) },
    ]);

    expect((await command('POST', `/bookings/${booking}/accept`, undefined, host.token)).status).toBe('SUCCESS');

    const history = await readHistory(booking, host.token);
    expect(history).toEqual([
      { status: 'requested', by: traveller.id, at: expect.any(String) },
      { status: 'confirmed', by: host.id, at: expect.any(String) },
    ]);
    expect(Date.parse(history[1].at)).toBeGreaterThanOrEqual(Date.parse(history[0].at));
    expect((await readBooking(booking, traveller.token)).contact).toEqual({ email: host.email });
  });

  it('never shares contacts for a declined request, and records who declined it', async () => {
    const booking = await book(traveller.token, await listing(host.token, { mode: 'request' }));
    expect((await command('POST', `/bookings/${booking}/decline`, undefined, host.token)).status).toBe('SUCCESS');

    expect(await readHistory(booking, traveller.token)).toEqual([
      { status: 'requested', by: traveller.id, at: expect.any(String) },
      { status: 'declined', by: host.id, at: expect.any(String) },
    ]);
    const declined = await readBooking(booking, host.token);
    expect(declined.status).toBe('declined');
    expect(declined.contact).toBeUndefined();
  });

  it('keeps the history and the contacts of a cancelled booking, which was confirmed', async () => {
    const booking = await book(traveller.token, await listing(host.token));
    expect((await command('POST', `/bookings/${booking}/cancel`, undefined, traveller.token)).status).toBe('SUCCESS');

    expect(await readHistory(booking, host.token)).toEqual([
      { status: 'confirmed', by: null, at: expect.any(String) },
      { status: 'cancelled', by: traveller.id, at: expect.any(String) },
    ]);
    const cancelled = await readBooking(booking, host.token);
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.contact).toEqual({ email: traveller.email });
  });

  it('shows the history to its two parties only: anyone else is told it is not found', async () => {
    const booking = await book(traveller.token, await listing(host.token));

    const refused = await call('GET', `/bookings/${booking}/history`, undefined, stranger.token);
    expect(refused.status).toBe(404);
    expect((await call('GET', `/bookings/${booking}/history`)).status).toBe(401);
  });
});
