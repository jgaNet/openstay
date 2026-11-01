import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-conditions-')), 'openstay.sqlite');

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

/** A published instant listing of the host, the booking's listing. */
async function listing(host: string): Promise<string> {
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
  return id;
}

/** A traveller quotes a stay and books it: the quote's id, then the booking's. */
async function quoteAndBook(traveller: string, listingId: string, stay: { checkIn: string; checkOut: string }) {
  const quoted = await command('POST', '/quotes', { listingId, ...stay, guests: 2 }, traveller);
  expect(quoted.status).toBe('SUCCESS');
  const booked = await command('POST', '/bookings', { quoteId: quoted.result }, traveller);
  expect(booked.status).toBe('SUCCESS');
  return { quoteId: quoted.result as string, bookingId: booked.result as string };
}

/**
 * The conditions a booking was under, over HTTP (ADR 29): every version, oldest first, the first brought by the traveller who booked
 * and each change of dates adding one. Only the traveller, the host and a member may read them; a version never changes.
 */
const STAY = { checkIn: '2099-10-02', checkOut: '2099-10-04' };
const MOVED = { checkIn: '2099-10-06', checkOut: '2099-10-09' };

describe("a booking's conditions", () => {
  let host: { token: string; id: string; email: string };
  let traveller: { token: string; id: string; email: string };
  let stranger: { token: string; id: string; email: string };

  beforeAll(async () => {
    host = await accountWith('ines.conditions@example.org', ['host']);
    traveller = await accountWith('tomas.conditions@example.org', ['traveller']);
    stranger = await accountWith('rita.conditions@example.org', ['traveller']);
  });

  it('gives the first version to the traveller and the host, brought by the traveller who booked', async () => {
    const { bookingId } = await quoteAndBook(traveller.token, await listing(host.token), STAY);

    const versions = await (await call('GET', `/bookings/${bookingId}/conditions`, undefined, traveller.token)).json();
    expect(versions).toEqual([
      {
        version: 1,
        since: expect.any(String),
        by: traveller.id,
        checkIn: STAY.checkIn,
        checkOut: STAY.checkOut,
        guests: 2,
        lines: expect.any(Array),
        total: 27000,
        cancellationPolicy: 'flexible',
        houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
      },
    ]);
    const asHost = await call('GET', `/bookings/${bookingId}/conditions`, undefined, host.token);
    expect(await asHost.json()).toEqual(versions);
  });

  it('adds a version with each change of dates, brought by the traveller, and never rewrites the first', async () => {
    const { bookingId } = await quoteAndBook(traveller.token, await listing(host.token), STAY);
    const first = await (await call('GET', `/bookings/${bookingId}/conditions`, undefined, traveller.token)).json();

    expect((await command('POST', `/bookings/${bookingId}/change-dates`, MOVED, traveller.token)).status).toBe(
      'SUCCESS',
    );

    const versions = await (await call('GET', `/bookings/${bookingId}/conditions`, undefined, host.token)).json();
    expect(versions).toHaveLength(2);
    expect(versions[0]).toEqual(first[0]);
    expect(Date.parse(versions[1].since)).toBeGreaterThanOrEqual(Date.parse(versions[0].since));
    expect(versions[1]).toEqual(
      expect.objectContaining({
        version: 2,
        since: expect.any(String),
        by: traveller.id,
        checkIn: MOVED.checkIn,
        checkOut: MOVED.checkOut,
      }),
    );
  });

  it('is not found to anyone but the traveller, the host and a member, and needs a signed-in account', async () => {
    const { bookingId } = await quoteAndBook(traveller.token, await listing(host.token), STAY);

    expect((await call('GET', `/bookings/${bookingId}/conditions`, undefined, stranger.token)).status).toBe(404);
    expect((await call('GET', `/bookings/${bookingId}/conditions`)).status).toBe(401);
    expect((await call('GET', `/bookings/${bookingId}/conditions`, undefined, traveller.token)).status).toBe(200);
  });
});
