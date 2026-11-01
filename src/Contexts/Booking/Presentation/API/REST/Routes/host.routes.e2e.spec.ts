import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * A host's dashboard over HTTP (ADR 25): the bookings of all their listings that share a night with a range, requested and
 * confirmed only, in check-in order; and each listing's occupancy over the range, whatever the listing's state. Only a host sees
 * either, and a range must name a night.
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-dashboard-')), 'openstay.sqlite');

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

const RANGE = 'from=2099-10-01&to=2099-10-31';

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
async function accountWith(email: string, roles: string[]): Promise<{ token: string; id: string }> {
  expect((await command('POST', '/accounts', { email, password: 'correct horse', roles })).status).toBe('SUCCESS');
  const { token } = await (await call('POST', '/accounts/login', { email, password: 'correct horse' })).json();
  const me = await (await call('GET', '/accounts/me', undefined, token)).json();
  return { token, id: me.id };
}

/** A listing of a host, published, and taking requests when `mode` says so; a draft stays a draft when `draft` is set. */
async function listing(host: string, { mode, draft }: { mode?: 'request'; draft?: boolean } = {}): Promise<string> {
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
  if (draft) return id;
  expect((await command('POST', `/listings/${id}/publish`, undefined, host)).status).toBe('SUCCESS');
  if (mode) expect((await command('PUT', `/listings/${id}/booking-mode`, { mode }, host)).status).toBe('SUCCESS');
  return id;
}

/** A traveller books a stay: the booking's id, as the operation answers it. */
async function bookStay(traveller: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoted = await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, traveller);
  expect(quoted.status).toBe('SUCCESS');
  const booked = await command('POST', '/bookings', { quoteId: quoted.result }, traveller);
  expect(booked.status).toBe('SUCCESS');
  return booked.result as string;
}

describe("a host's dashboard", () => {
  let host: { token: string; id: string };
  let stranger: { token: string; id: string };
  let traveller: { token: string; id: string };
  let flat: string;
  let requested: string;
  let draft: string;
  let confirmedStay: string;
  let waitingStay: string;

  beforeAll(async () => {
    host = await accountWith('ines.dashboard@example.org', ['host']);
    stranger = await accountWith('hugo.dashboard@example.org', ['host']);
    traveller = await accountWith('sara.dashboard@example.org', ['traveller']);

    flat = await listing(host.token);
    requested = await listing(host.token, { mode: 'request' });
    draft = await listing(host.token, { draft: true });

    // Ten and eleven October are blocked: the flat has 28 bookable nights of the 30 in the range.
    expect(
      (await command('POST', `/listings/${flat}/block`, { from: '2099-10-10', to: '2099-10-12' }, host.token)).status,
    ).toBe('SUCCESS');

    confirmedStay = await bookStay(traveller.token, flat, '2099-10-02', '2099-10-04');
    waitingStay = await bookStay(traveller.token, requested, '2099-10-05', '2099-10-07');
    // Outside the range, and a stay that ends the day the range starts: it shares no night with it.
    await bookStay(traveller.token, flat, '2099-11-01', '2099-11-03');
    await bookStay(traveller.token, flat, '2099-09-29', '2099-10-01');
  });

  it('lists the bookings of all the host’s listings that share a night with the range, in check-in order', async () => {
    const response = await call('GET', `/hosts/me/bookings?${RANGE}`, undefined, host.token);
    expect(response.status).toBe(200);
    const bookings = await response.json();

    expect(bookings.map((booking: { id: string }) => booking.id)).toEqual([confirmedStay, waitingStay]);
    expect(bookings.map((booking: { status: string }) => booking.status)).toEqual(['confirmed', 'requested']);
    expect(bookings[0]).toMatchObject({
      listingId: flat,
      hostId: host.id,
      checkIn: '2099-10-02',
      checkOut: '2099-10-04',
    });
  });

  it('lists none of another host’s bookings, and none when the host has no listing', async () => {
    const response = await call('GET', `/hosts/me/bookings?${RANGE}`, undefined, stranger.token);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });

  it('refuses an account that is not a host, and an account that is not signed in', async () => {
    const refused = await call('GET', `/hosts/me/bookings?${RANGE}`, undefined, traveller.token);
    expect(refused.status).toBe(400);
    expect((await refused.json()).message).toBe('Only a host sees its bookings and occupancy');

    expect((await call('GET', `/hosts/me/occupancy?${RANGE}`)).status).toBe(401);
  });

  it('refuses a range that names no night', async () => {
    const response = await call('GET', '/hosts/me/bookings?from=2099-10-05&to=2099-10-05', undefined, host.token);
    expect(response.status).toBe(400);
  });

  it('gives each listing its occupancy whatever its state, in id order: the booked share of the bookable nights, rounded down', async () => {
    const response = await call('GET', `/hosts/me/occupancy?${RANGE}`, undefined, host.token);
    expect(response.status).toBe(200);
    const rows: { listingId: string; availableNights: number; bookedNights: number; occupancy: number }[] =
      await response.json();

    expect(rows.map(row => row.listingId)).toEqual([flat, requested, draft].sort());
    const byId = Object.fromEntries(rows.map(row => [row.listingId, row]));
    // 2 of 28 bookable nights: 7.14… per cent, rounded down. The waiting request holds nothing a confirmed booking takes.
    expect(byId[flat]).toEqual({ listingId: flat, availableNights: 28, bookedNights: 2, occupancy: 7 });
    expect(byId[requested]).toEqual({ listingId: requested, availableNights: 30, bookedNights: 0, occupancy: 0 });
    expect(byId[draft]).toEqual({ listingId: draft, availableNights: 30, bookedNights: 0, occupancy: 0 });
  });

  it('gives a listing with no bookable night an occupancy of 0', async () => {
    const closed = await listing(host.token, { draft: true });
    expect(
      (await command('POST', `/listings/${closed}/block`, { from: '2099-10-01', to: '2099-10-31' }, host.token)).status,
    ).toBe('SUCCESS');

    const rows = await (await call('GET', `/hosts/me/occupancy?${RANGE}`, undefined, host.token)).json();
    expect(rows.find((row: { listingId: string }) => row.listingId === closed)).toEqual({
      listingId: closed,
      availableNights: 0,
      bookedNights: 0,
      occupancy: 0,
    });
  });
});
