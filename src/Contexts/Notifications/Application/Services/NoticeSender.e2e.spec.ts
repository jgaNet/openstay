import { createServer, IncomingMessage, Server } from 'http';
import { AddressInfo } from 'net';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

type Notice = { id: string; kind: string; hostId: string; bookingId: string };

// The outside service: it refuses the first attempt of every notice with a 500, then accepts it.
const received: Notice[] = [];
const accepted = new Map<string, Notice>();
let service: Server;
let app: FastifyApplication;
let api: string;

const body = (request: IncomingMessage) =>
  new Promise<string>(resolve => {
    let data = '';
    request.on('data', chunk => (data += chunk));
    request.on('end', () => resolve(data));
  });

beforeAll(async () => {
  service = createServer(async (request, response) => {
    const notice = JSON.parse(await body(request)) as Notice;
    const seen = received.some(({ id }) => id === notice.id);
    received.push(notice);
    if (seen) accepted.set(notice.id, notice);
    response.statusCode = seen ? 204 : 500;
    response.end();
  });
  await new Promise<void>(resolve => service.listen(0, '127.0.0.1', resolve));
  process.env.NOTIFY_URL = `http://127.0.0.1:${(service.address() as AddressInfo).port}/notices`;
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
  delete process.env.NOTIFY_URL;
  await new Promise(resolve => service.close(resolve));
});

const send = (method: string, path: string, payload?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(payload !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: payload !== undefined ? JSON.stringify(payload) : undefined,
  });
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function command(method: string, path: string, payload: unknown, token?: string) {
  const response = await send(method, path, payload, token);
  expect(response.status).toBe(202);
  const { operationId } = await response.json();
  for (let attempt = 0; attempt < 100; attempt++) {
    const record = await (await send('GET', `/operations/${operationId}`, undefined, token)).json();
    if (record.status !== 'PENDING') return record as { status: string; result?: { id: string } };
    await pause(20);
  }
  throw new Error(`Operation ${operationId} never ended`);
}

async function account(email: string, roles: string[]): Promise<{ token: string }> {
  await command('POST', '/accounts', { email, password: 'correct horse', roles });
  const { token } = await (await send('POST', '/accounts/login', { email, password: 'correct horse' })).json();
  return { token };
}

async function until(done: () => boolean, ms = 8000) {
  for (const start = Date.now(); !done(); await pause(50)) {
    if (Date.now() - start > ms) throw new Error('never happened');
  }
}

const inDays = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

describe('notify the host', () => {
  it('sends one notice per new booking and request, again with the same body until it is accepted, and none for an acceptance', async () => {
    const host = await account('notice-host@example.com', ['host', 'traveller']);
    const traveller = await account('notice-traveller@example.com', ['traveller']);
    const listing = (
      await command(
        'POST',
        '/listings',
        {
          title: 'Noticed',
          city: 'Noticeham',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id;
    await command('POST', `/listings/${listing}/publish`, undefined, host.token);
    const book = async (from: number, to: number) => {
      const quote = await command(
        'POST',
        '/quotes',
        { listingId: listing, checkIn: inDays(from), checkOut: inDays(to), guests: 1 },
        traveller.token,
      );
      const booked = await command('POST', '/bookings', { quoteId: quote.result!.id }, traveller.token);
      expect(booked.status).toBe('SUCCESS');
      return booked.result!.id;
    };

    const confirmed = await book(10, 12);
    await command('PUT', `/listings/${listing}/booking-mode`, { mode: 'request' }, host.token);
    const requested = await book(20, 22);
    expect((await command('POST', `/bookings/${requested}/accept`, undefined, host.token)).status).toBe('SUCCESS');

    const { hostId } = await (await send('GET', `/bookings/${confirmed}`, undefined, host.token)).json();
    expect(hostId).toEqual(expect.any(String));
    await until(() => accepted.size === 2);
    await pause(1500);
    const notices = [...accepted.values()].sort((a, b) => a.kind.localeCompare(b.kind));
    expect(notices).toEqual([
      { id: expect.any(String), kind: 'booking-confirmed', hostId, bookingId: confirmed },
      { id: expect.any(String), kind: 'booking-requested', hostId, bookingId: requested },
    ]);
    // Each was refused once, sent again with the same body, accepted, and never sent after.
    for (const notice of notices) {
      expect(received.filter(({ id }) => id === notice.id)).toEqual([notice, notice]);
    }
    expect(received).toHaveLength(4);
  });
});
