import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { inWindow } from './fixtureDays';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * Changing a booking's dates, over HTTP: the traveller who made a confirmed booking moves it to other dates; the booking
 * reads the new dates and the lines of a quote for them; the nights it no longer needs are free for others, and a night
 * another booking holds refuses the change. The change is a `changed` step of the history. The host, a stranger and a
 * request still waiting are refused.
 */
describe('changing the dates of a booking over the API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<{ api: string; app: FastifyApplication }> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'change-dates-e2e-secret';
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
    dir = mkdtempSync(join(tmpdir(), 'openstay-change-dates-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
  });

  it('the traveller moves a confirmed booking: it reads the new dates and the price of a quote for them, its history records the change, and the nights it dropped are free', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'move-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'move-traveller@example.test', ['traveller']);
    const other = await tokenFor(api, 'move-other@example.test', ['traveller']);
    const id = await listing(api, host, 'flexible');
    const bookingId = (await bookStay(api, traveller, id, inWindow('2030-06-10'), inWindow('2030-06-12'))).body
      .id as string;

    const moved = await call(
      api,
      'POST',
      `/bookings/${bookingId}/change-dates`,
      { checkIn: inWindow('2030-06-11'), checkOut: inWindow('2030-06-14') },
      traveller,
    );
    expect(moved.status).toBe(204);

    const read = await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller);
    expect(read.body).toMatchObject({
      status: 'confirmed',
      checkIn: inWindow('2030-06-11'),
      checkOut: inWindow('2030-06-14'),
      total: 32500,
    });
    expect(read.body.lines).toEqual([
      { label: 'Nights', for: 'host', amount: 30000 },
      { label: 'Cleaning fee', for: 'host', amount: 2500 },
      { label: 'Tourist tax', for: 'external', amount: 0 },
      { label: 'OpenStay share', for: 'platform', amount: 0 },
    ]);

    const history = await call(api, 'GET', `/bookings/${bookingId}/history`, undefined, traveller);
    expect(history.body.map((step: { status: string }) => step.status)).toEqual(['confirmed', 'changed']);
    expect(history.body[1].by).not.toBeNull();

    // The night the booking dropped is free; the nights it keeps and the new ones are its own now.
    expect((await bookStay(api, other, id, inWindow('2030-06-10'), inWindow('2030-06-11'))).status).toBe(201);
    const takenNight = await call(
      api,
      'POST',
      '/quotes',
      { listingId: id, checkIn: inWindow('2030-06-13'), checkOut: inWindow('2030-06-14'), guests: 2 },
      other,
    );
    expect(takenNight.status).toBe(422);
  });

  it('a change into a night another booking holds is refused, and the booking keeps its dates', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'taken-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'taken-traveller@example.test', ['traveller']);
    const other = await tokenFor(api, 'taken-other@example.test', ['traveller']);
    const id = await listing(api, host, 'flexible');
    const bookingId = (await bookStay(api, traveller, id, inWindow('2030-07-01'), inWindow('2030-07-03'))).body
      .id as string;
    expect((await bookStay(api, other, id, inWindow('2030-07-05'), inWindow('2030-07-07'))).status).toBe(201);

    const refused = await call(
      api,
      'POST',
      `/bookings/${bookingId}/change-dates`,
      { checkIn: inWindow('2030-07-04'), checkOut: inWindow('2030-07-06') },
      traveller,
    );
    expect(refused.status).toBe(422);
    expect((await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller)).body).toMatchObject({
      checkIn: inWindow('2030-07-01'),
      checkOut: inWindow('2030-07-03'),
    });
    expect((await call(api, 'GET', `/bookings/${bookingId}/history`, undefined, traveller)).body).toHaveLength(1);
  });

  it('only the traveller moves the dates: the host is refused, a stranger does not see the booking, and a request waiting for its host cannot move', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'refuse-move-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'refuse-move-traveller@example.test', ['traveller']);
    const stranger = await tokenFor(api, 'refuse-move-stranger@example.test', ['traveller']);
    const id = await listing(api, host, 'flexible');
    const dates = { checkIn: inWindow('2030-08-02'), checkOut: inWindow('2030-08-04') };
    const confirmedId = (await bookStay(api, traveller, id, inWindow('2030-08-01'), inWindow('2030-08-03'))).body
      .id as string;

    expect((await call(api, 'POST', `/bookings/${confirmedId}/change-dates`, dates, host)).status).toBe(403);
    expect((await call(api, 'POST', `/bookings/${confirmedId}/change-dates`, dates, stranger)).status).toBe(404);
    expect(
      (await call(api, 'POST', `/bookings/${confirmedId}/change-dates`, { checkIn: '2030-08-02' }, traveller)).status,
    ).toBe(400);

    expect((await call(api, 'PUT', `/listings/${id}/booking-mode`, { mode: 'request' }, host)).status).toBe(204);
    const requestedId = (await bookStay(api, traveller, id, inWindow('2030-09-01'), inWindow('2030-09-03'))).body
      .id as string;
    expect((await call(api, 'POST', `/bookings/${requestedId}/change-dates`, dates, traveller)).status).toBe(409);
    expect((await call(api, 'GET', `/bookings/${requestedId}`, undefined, traveller)).body.status).toBe('requested');
  });

  it('a booking shows the nights of its quote, and a change of dates shows the nights of the new stay', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'nights-booking-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'nights-booking-traveller@example.test', ['traveller']);
    const id = await listing(api, host, 'flexible');
    const bookingId = (await bookStay(api, traveller, id, inWindow('2030-06-10'), inWindow('2030-06-12'))).body
      .id as string;

    const booked = await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller);
    expect(booked.body.nightlyPrices).toEqual([
      { date: inWindow('2030-06-10'), price: 10000 },
      { date: inWindow('2030-06-11'), price: 10000 },
    ]);

    const moved = await call(
      api,
      'POST',
      `/bookings/${bookingId}/change-dates`,
      { checkIn: inWindow('2030-06-11'), checkOut: inWindow('2030-06-14') },
      traveller,
    );
    expect(moved.status).toBe(204);

    const read = await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller);
    expect(read.body.nightlyPrices).toEqual([
      { date: inWindow('2030-06-11'), price: 10000 },
      { date: inWindow('2030-06-12'), price: 10000 },
      { date: inWindow('2030-06-13'), price: 10000 },
    ]);
    const nights = read.body.lines.find((line: { label: string }) => line.label === 'Nights');
    const added = read.body.nightlyPrices.reduce((sum: number, night: { price: number }) => sum + night.price, 0);
    expect(added).toBe(nights.amount);
  });
});
