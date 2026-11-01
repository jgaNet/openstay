import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-quote-mine-')), 'openstay.sqlite');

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

/**
 * A traveller's quotes over HTTP (ADR 29): the most recently given first, each with whether it is still valid, which booking it
 * does not change. A quote is listed to its traveller and to nobody else.
 */
const STAY = { checkIn: '2099-10-02', checkOut: '2099-10-04' };

describe("a traveller's quotes", () => {
  let host: { token: string; id: string; email: string };
  let traveller: { token: string; id: string; email: string };
  let stranger: { token: string; id: string; email: string };

  beforeAll(async () => {
    host = await accountWith('ines.quote-mine@example.org', ['host']);
    traveller = await accountWith('tomas.quote-mine@example.org', ['traveller']);
    stranger = await accountWith('rita.quote-mine@example.org', ['traveller']);
  });

  it('lists nothing to a stranger, and needs a signed-in account', async () => {
    expect((await call('GET', '/quotes/mine', undefined, stranger.token)).status).toBe(200);
    expect(await (await call('GET', '/quotes/mine', undefined, stranger.token)).json()).toEqual([]);
    expect((await call('GET', '/quotes/mine')).status).toBe(401);
  });

  it('lists the quotes most recent first, valid until their validUntil, booked or not', async () => {
    const id = await listing(host.token);
    const first = await command('POST', '/quotes', { listingId: id, ...STAY, guests: 2 }, traveller.token);
    expect((await command('POST', '/bookings', { quoteId: first.result }, traveller.token)).status).toBe('SUCCESS');

    const listed = await (await call('GET', '/quotes/mine', undefined, traveller.token)).json();
    expect(listed).toEqual([
      {
        id: first.result,
        listingId: id,
        checkIn: STAY.checkIn,
        checkOut: STAY.checkOut,
        guests: 2,
        total: 27000,
        validUntil: expect.any(String),
        valid: true,
      },
    ]);

    // Half an hour later the first quote is past its validUntil, and a new quote is valid.
    freezeClockAt('2098-12-15T10:45:00.000Z');
    // Another stay: the first one's nights are taken by its booking.
    const second = await command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: '2099-10-12', checkOut: '2099-10-14', guests: 2 },
      traveller.token,
    );
    expect(second.status).toBe('SUCCESS');
    const later = await (await call('GET', '/quotes/mine', undefined, traveller.token)).json();
    expect(later.map((quote: { id: string; valid: boolean }) => [quote.id, quote.valid])).toEqual([
      [second.result, true],
      [first.result, false],
    ]);
    expect(await (await call('GET', '/quotes/mine', undefined, host.token)).json()).toEqual([]);
  });
});
