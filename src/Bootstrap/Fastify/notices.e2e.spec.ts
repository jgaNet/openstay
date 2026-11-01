import { mkdtempSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * A new booking tells its host (ADR 11), over HTTP as the outside service hears it: a confirmed booking and a request each owe
 * the host one notice; a notice the service refuses is sent again with the same id; and a notice it accepts is not sent again,
 * nor is a request's acceptance a new notice. The service is a local server that answers what the test tells it to.
 */
type Received = { at: number; body: Record<string, unknown> };

let app: FastifyApplication;
let api: string;
let service: Server;
const received: Received[] = [];
/** The statuses the service answers to its next notices, in order; 202 once the list is empty. */
let answers: number[] = [];

beforeAll(() => freezeClockAt('2098-12-15T10:00:00.000Z'));
afterAll(() => releaseClock());

beforeAll(async () => {
  service = createServer((request, response) => {
    let data = '';
    request.on('data', chunk => (data += chunk));
    request.on('end', () => {
      received.push({ at: Date.now(), body: JSON.parse(data) });
      response.writeHead(answers.shift() ?? 202);
      response.end();
    });
  });
  await new Promise<void>(resolve => service.listen(0, '127.0.0.1', resolve));
  const { port } = service.address() as AddressInfo;

  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'openstay-notices-')), 'openstay.sqlite');
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  app = await createApplication({ notifyUrl: `http://127.0.0.1:${port}/notices` });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
  service.close();
});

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

async function accountWith(email: string, roles: string[]): Promise<string> {
  expect((await command('POST', '/accounts', { email, password: 'correct horse', roles })).status).toBe('SUCCESS');
  const { token } = await (await call('POST', '/accounts/login', { email, password: 'correct horse' })).json();
  return token;
}

const LOFT = {
  title: 'Canal-side loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 3000,
  cancellationPolicy: 'moderate',
};

/** Drafts and publishes a listing, in the booking mode given (instant when none is). */
async function listing(token: string, mode?: string): Promise<string> {
  const done = await command('POST', '/listings', LOFT, token);
  expect(done.status).toBe('SUCCESS');
  const id = done.result as string;
  if (mode) expect((await command('PUT', `/listings/${id}/booking-mode`, { mode }, token)).status).toBe('SUCCESS');
  expect((await command('POST', `/listings/${id}/publish`, undefined, token)).status).toBe('SUCCESS');
  return id;
}

async function bookFrom(traveller: string, listingId: string, checkIn: string, checkOut: string) {
  const quoted = await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, traveller);
  expect(quoted.status).toBe('SUCCESS');
  return command('POST', '/bookings', { quoteId: quoted.result }, traveller) as Promise<{
    status: string;
    result: string;
  }>;
}

async function waitUntil(condition: () => boolean, withinMs = 5000) {
  const until = Date.now() + withinMs;
  while (!condition()) {
    if (Date.now() > until) throw new Error('the condition never held');
    await new Promise(resolve => setTimeout(resolve, 20));
  }
}

const quietFor = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('a new booking owes its host one notice, sent until the service accepts it', () => {
  it('sends a confirmed booking to its host, sends it again with the same id after a refusal, then stops once accepted', async () => {
    const host = await accountWith('hana.host@example.org', ['host']);
    const traveller = await accountWith('tomas.traveller@example.org', ['traveller']);
    const loft = await listing(host);

    answers = [503];
    const booked = await bookFrom(traveller, loft, '2099-11-02', '2099-11-04');
    expect(booked.status).toBe('SUCCESS');
    await waitUntil(() => received.length >= 2);

    const read = await (await call('GET', `/bookings/${booked.result}`, undefined, traveller)).json();
    const [refused, accepted] = received;
    expect(refused.body).toEqual({
      id: expect.any(String),
      kind: 'booking-confirmed',
      hostId: read.hostId,
      bookingId: booked.result,
    });
    expect(accepted.body).toEqual(refused.body);
    // The first retry comes within a second of the refusal.
    expect(accepted.at - refused.at).toBeLessThan(1500);

    // Accepted: the notice is not sent again.
    await quietFor(1500);
    expect(received.length).toBe(2);
  });

  it('owes a request its own notice, and accepting the request owes none', async () => {
    const host = await accountWith('ines.host@example.org', ['host']);
    const traveller = await accountWith('joao.traveller@example.org', ['traveller']);
    const loft = await listing(host, 'request');
    const before = received.length;

    const asked = await bookFrom(traveller, loft, '2099-12-02', '2099-12-04');
    expect(asked.status).toBe('SUCCESS');
    await waitUntil(() => received.length === before + 1);
    expect(received[before].body).toEqual({
      id: expect.any(String),
      kind: 'booking-requested',
      hostId: expect.any(String),
      bookingId: asked.result,
    });

    expect((await command('POST', `/bookings/${asked.result}/accept`, undefined, host)).status).toBe('SUCCESS');
    await quietFor(1500);
    expect(received.length).toBe(before + 1);
  });
});
