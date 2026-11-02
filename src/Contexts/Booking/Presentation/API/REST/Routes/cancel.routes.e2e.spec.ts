import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { inWindow } from './fixtureDays';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * Cancelling a booking, over HTTP: the traveller who made a confirmed booking or its host cancels it, once; the booking
 * reads as cancelled, with who cancelled it and what is owed back, owed and never refunded; its nights are free again;
 * a request still waiting, or a stranger, is refused.
 */
describe('cancelling a booking over the API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<{ api: string; app: FastifyApplication }> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'cancel-e2e-secret';
    const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
    const logger = { info() {}, warn() {}, debug() {}, error() {} };
    const app = await createApplication({ logger });
    await app.start(0);
    apps.push(app);
    return { api: `${app.address}/${app.apiPrefix}`, app };
  };

  const call = async (api: string, method: string, path: string, body?: unknown, token?: string) => {
    const response = await fetch(`${api}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  };

  const tokenFor = async (api: string, email: string, roles: string[]) => {
    await call(api, 'POST', '/accounts', { email, password: 'a long password', roles });
    const signedIn = await call(api, 'POST', '/accounts/login', { email, password: 'a long password' });
    return signedIn.body.token as string;
  };

  const listing = async (api: string, token: string, cancellationPolicy: string) => {
    const drafted = await call(
      api,
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 4,
        nightlyPrice: 10000,
        cleaningFee: 2500,
        cancellationPolicy,
      },
      token,
    );
    expect(drafted.status).toBe(201);
    expect((await call(api, 'POST', `/listings/${drafted.body.id}/publish`, undefined, token)).status).toBe(204);
    return drafted.body.id as string;
  };

  const bookStay = async (api: string, token: string, listingId: string, checkIn: string, checkOut: string) => {
    const quoted = await call(api, 'POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token);
    expect(quoted.status).toBe(201);
    return call(api, 'POST', '/bookings', { quoteId: quoted.body.id }, token);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-cancel-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
  });

  it('the traveller cancels a confirmed booking: it reads as cancelled, its refund owed, and its nights free again', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'cancel-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'cancel-traveller@example.test', ['traveller']);
    const other = await tokenFor(api, 'cancel-other@example.test', ['traveller']);
    const id = await listing(api, host, 'moderate');
    const booked = await bookStay(api, traveller, id, inWindow('2030-06-10'), inWindow('2030-06-12'));
    expect(booked.status).toBe(201);
    const bookingId = booked.body.id as string;

    const takenQuote = await call(
      api,
      'POST',
      '/quotes',
      { listingId: id, checkIn: inWindow('2030-06-10'), checkOut: inWindow('2030-06-12'), guests: 2 },
      other,
    );
    expect(takenQuote.status).toBe(422);
    expect((await call(api, 'POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe(204);

    const read = await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller);
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({
      status: 'cancelled',
      cancellation: { by: 'traveller' },
      refund: { amount: read.body.cancellation.refundable, status: 'owed' },
    });
    expect(read.body.refund.amount).toBe(read.body.total);
    expect((await bookStay(api, other, id, inWindow('2030-06-10'), inWindow('2030-06-12'))).status).toBe(201);
  });

  it('the host cancels, everything is owed back; a second cancellation is refused as not cancellable', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'host-cancel-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'host-cancel-traveller@example.test', ['traveller']);
    const id = await listing(api, host, 'strict');
    const bookingId = (await bookStay(api, traveller, id, inWindow('2030-07-01'), inWindow('2030-07-03'))).body
      .id as string;

    expect((await call(api, 'POST', `/bookings/${bookingId}/cancel`, undefined, host)).status).toBe(204);

    const read = await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller);
    expect(read.body).toMatchObject({
      status: 'cancelled',
      cancellation: { by: 'host', refundable: read.body.total },
      refund: { amount: read.body.total, status: 'owed' },
    });
    expect((await call(api, 'POST', `/bookings/${bookingId}/cancel`, undefined, host)).status).toBe(409);
  });

  it('a stranger does not see the booking, and a request waiting for its host cannot be cancelled', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'refuse-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'refuse-traveller@example.test', ['traveller']);
    const stranger = await tokenFor(api, 'refuse-stranger@example.test', ['traveller']);
    const id = await listing(api, host, 'flexible');
    expect((await call(api, 'PUT', `/listings/${id}/booking-mode`, { mode: 'request' }, host)).status).toBe(204);
    const bookingId = (await bookStay(api, traveller, id, inWindow('2030-08-01'), inWindow('2030-08-03'))).body
      .id as string;

    expect((await call(api, 'POST', `/bookings/${bookingId}/cancel`, undefined, stranger)).status).toBe(404);
    expect((await call(api, 'POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe(409);
    expect((await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller)).body.status).toBe('requested');
  });
});
