import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { inWindow } from './fixtureDays';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * A booking's history and who may contact whom, over HTTP: every change of a booking's state is kept with who made it
 * and when, oldest first, and only its traveller and its host read it; once a booking is confirmed, each party reads the
 * other's email, and a request that waits, is declined or expires never shows it, while a cancelled booking still does.
 */
describe('a booking history and contact details over the API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<{ api: string; app: FastifyApplication }> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'history-e2e-secret';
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

  const listing = async (api: string, token: string, mode: 'instant' | 'request') => {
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
        cancellationPolicy: 'moderate',
      },
      token,
    );
    expect(drafted.status).toBe(201);
    expect((await call(api, 'POST', `/listings/${drafted.body.id}/publish`, undefined, token)).status).toBe(204);
    if (mode === 'request') {
      expect((await call(api, 'PUT', `/listings/${drafted.body.id}/booking-mode`, { mode }, token)).status).toBe(204);
    }
    return drafted.body.id as string;
  };

  const bookStay = async (api: string, token: string, listingId: string, checkIn: string, checkOut: string) => {
    const quoted = await call(api, 'POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token);
    expect(quoted.status).toBe(201);
    const asked = await call(api, 'POST', '/bookings', { quoteId: quoted.body.id }, token);
    expect(asked.status).toBe(201);
    return asked.body.id as string;
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-history-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.BOOKING_REQUEST_TTL_SECONDS;
  });

  it('a booking confirmed at once has one step, made by nobody; its traveller and host read it, a stranger does not', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'instant-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'instant-traveller@example.test', ['traveller']);
    const stranger = await tokenFor(api, 'instant-stranger@example.test', ['traveller']);
    const id = await listing(api, host, 'instant');
    const bookingId = await bookStay(api, traveller, id, inWindow('2030-06-01'), inWindow('2030-06-04'));

    const asTraveller = await call(api, 'GET', `/bookings/${bookingId}/history`, undefined, traveller);
    expect(asTraveller.status).toBe(200);
    expect(asTraveller.body).toEqual([{ status: 'confirmed', by: null, at: expect.any(String) }]);
    expect((await call(api, 'GET', `/bookings/${bookingId}/history`, undefined, host)).body).toEqual(asTraveller.body);
    expect((await call(api, 'GET', `/bookings/${bookingId}/history`, undefined, stranger)).status).toBe(404);
    expect((await call(api, 'GET', `/bookings/${bookingId}/history`)).status).toBe(401);
    expect((await call(api, 'GET', `/bookings/missing/history`, undefined, traveller)).status).toBe(404);
  });

  it('a request accepted by its host reads requested by its traveller, then confirmed by its host, oldest first', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'accept-history-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'accept-history-traveller@example.test', ['traveller']);
    const id = await listing(api, host, 'request');
    const bookingId = await bookStay(api, traveller, id, inWindow('2030-06-01'), inWindow('2030-06-04'));

    const waiting = await call(api, 'GET', `/bookings/${bookingId}/history`, undefined, host);
    expect(waiting.body).toEqual([{ status: 'requested', by: expect.any(String), at: expect.any(String) }]);
    const requesterId = (await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller)).body.travellerId;
    expect(waiting.body[0].by).toBe(requesterId);

    expect((await call(api, 'POST', `/bookings/${bookingId}/accept`, undefined, host)).status).toBe(204);

    const accepted = await call(api, 'GET', `/bookings/${bookingId}/history`, undefined, traveller);
    expect(accepted.body.map((step: { status: string }) => step.status)).toEqual(['requested', 'confirmed']);
    expect(accepted.body[1].by).toBe((await call(api, 'GET', `/bookings/${bookingId}`, undefined, host)).body.hostId);
    expect(Date.parse(accepted.body[1].at)).toBeGreaterThanOrEqual(Date.parse(accepted.body[0].at));
  });

  it('a declined request reads requested then declined by its host; it never shows the other party', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'decline-history-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'decline-history-traveller@example.test', ['traveller']);
    const id = await listing(api, host, 'request');
    const bookingId = await bookStay(api, traveller, id, inWindow('2030-06-01'), inWindow('2030-06-04'));

    expect((await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller)).body.contact).toBeUndefined();
    expect((await call(api, 'POST', `/bookings/${bookingId}/decline`, undefined, host)).status).toBe(204);

    const history = await call(api, 'GET', `/bookings/${bookingId}/history`, undefined, traveller);
    expect(history.body.map((step: { status: string }) => step.status)).toEqual(['requested', 'declined']);
    expect(history.body[1].by).toBe((await call(api, 'GET', `/bookings/${bookingId}`, undefined, host)).body.hostId);

    const read = await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller);
    expect(read.body.status).toBe('declined');
    expect(read.body.contact).toBeUndefined();
    expect((await call(api, 'GET', `/bookings/${bookingId}`, undefined, host)).body.contact).toBeUndefined();
  });

  it('an expired request reads requested then expired with nobody acting, before and after the sweep records it', async () => {
    process.env.BOOKING_REQUEST_TTL_SECONDS = '1';
    const { api, app } = await boot();
    const host = await tokenFor(api, 'expire-history-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'expire-history-traveller@example.test', ['traveller']);
    const id = await listing(api, host, 'request');
    const bookingId = await bookStay(api, traveller, id, inWindow('2030-06-01'), inWindow('2030-06-04'));

    await new Promise(resolve => setTimeout(resolve, 1200));

    const expiredAt = await call(api, 'GET', `/bookings/${bookingId}/history`, undefined, traveller);
    expect(expiredAt.body.map((step: { status: string }) => step.status)).toEqual(['requested', 'expired']);
    expect(expiredAt.body[1].by).toBeNull();

    const { bookingRequestSweep } = await import('@Contexts/Booking/module.local');
    expect(await bookingRequestSweep.run(app.executionContext('history-sweep-test'))).toBe(1);

    const recorded = await call(api, 'GET', `/bookings/${bookingId}/history`, undefined, host);
    expect(recorded.body).toEqual(expiredAt.body);
    expect((await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller)).body.contact).toBeUndefined();
  });

  it('a confirmed booking shows each party the other one’s email, and a cancelled one still does, with its cancellation in the history', async () => {
    const { api } = await boot();
    const hostEmail = 'contact-host@example.test';
    const travellerEmail = 'contact-traveller@example.test';
    const host = await tokenFor(api, hostEmail, ['host']);
    const traveller = await tokenFor(api, travellerEmail, ['traveller']);
    const id = await listing(api, host, 'instant');
    const bookingId = await bookStay(api, traveller, id, inWindow('2030-06-01'), inWindow('2030-06-04'));

    expect((await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller)).body.contact).toEqual({
      email: hostEmail,
    });
    expect((await call(api, 'GET', `/bookings/${bookingId}`, undefined, host)).body.contact).toEqual({
      email: travellerEmail,
    });

    expect((await call(api, 'POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe(204);

    const cancelled = await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller);
    expect(cancelled.body.status).toBe('cancelled');
    expect(cancelled.body.contact).toEqual({ email: hostEmail });
    expect((await call(api, 'GET', `/bookings/${bookingId}`, undefined, host)).body.contact).toEqual({
      email: travellerEmail,
    });

    const history = await call(api, 'GET', `/bookings/${bookingId}/history`, undefined, host);
    expect(history.body.map((step: { status: string }) => step.status)).toEqual(['confirmed', 'cancelled']);
    expect(history.body[1]).toEqual({ status: 'cancelled', by: cancelled.body.travellerId, at: expect.any(String) });
  });

  it('a booking made before its history was kept reads as the one state its row records', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'legacy-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'legacy-traveller@example.test', ['traveller']);
    const id = await listing(api, host, 'instant');
    const bookingId = await bookStay(api, traveller, id, inWindow('2030-06-01'), inWindow('2030-06-04'));

    // A booking written before the history was kept has no rows in booking_history.
    const { applicationDatabase } = await import('@Bootstrap/Fastify/database');
    await applicationDatabase.writer.run('DELETE FROM booking_history WHERE booking_id = ?', bookingId);

    const legacy = await call(api, 'GET', `/bookings/${bookingId}/history`, undefined, traveller);
    expect(legacy.body).toEqual([{ status: 'confirmed', by: null, at: expect.any(String) }]);
    expect(Number.isNaN(Date.parse(legacy.body[0].at))).toBe(false);
  });
});
