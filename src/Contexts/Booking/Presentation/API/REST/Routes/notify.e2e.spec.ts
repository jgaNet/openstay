import { createServer, Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { inWindow } from './fixtureDays';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/** Notifying the host over HTTP: a flaky outside service, retried until it accepts, one notice per booking. */
describe('notifying the host', () => {
  let dir: string;
  let app: FastifyApplication | undefined;
  let service: Server | undefined;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-notify-e2e-'));
  });

  afterEach(async () => {
    await app?.stop();
    await new Promise(resolve => (service ? service.close(resolve) : resolve(undefined)));
    app = undefined;
    service = undefined;
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.NOTIFY_URL;
  });

  const startService = async (refusals: number) => {
    const received: Array<Record<string, string>> = [];
    let refused = 0;
    service = createServer((request, response) => {
      let text = '';
      request.on('data', chunk => (text += chunk));
      request.on('end', () => {
        received.push(JSON.parse(text));
        if (refused < refusals) {
          refused++;
          response.statusCode = 503;
        } else {
          response.statusCode = 204;
        }
        response.end();
      });
    });
    await new Promise<void>(resolve => service!.listen(0, resolve));
    const { port } = service.address() as { port: number };
    return { url: `http://127.0.0.1:${port}/notify`, received };
  };

  const boot = async (notifyUrl?: string) => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'notify-e2e-secret';
    if (notifyUrl) process.env.NOTIFY_URL = notifyUrl;
    const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
    app = await createApplication({ logger: { info() {}, warn() {}, debug() {}, error() {} } });
    await app.start(0);
    return `${app.address}/${app.apiPrefix}`;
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
    return (await call(api, 'POST', '/accounts/login', { email, password: 'a long password' })).body.token as string;
  };

  const book = async (api: string, mode: 'instant' | 'request') => {
    const host = await tokenFor(api, 'notify-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'notify-traveller@example.test', ['traveller']);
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
      host,
    );
    const listingId = drafted.body.id as string;
    await call(api, 'POST', `/listings/${listingId}/publish`, undefined, host);
    if (mode === 'request') await call(api, 'PUT', `/listings/${listingId}/booking-mode`, { mode }, host);
    const quote = await call(
      api,
      'POST',
      '/quotes',
      { listingId, checkIn: inWindow('2030-06-01'), checkOut: inWindow('2030-06-04'), guests: 2 },
      traveller,
    );
    const booked = await call(api, 'POST', '/bookings', { quoteId: quote.body.id }, traveller);
    expect(booked.status).toBe(201);
    return { bookingId: booked.body.id as string, host };
  };

  const until = async (condition: () => boolean, ms = 8000) => {
    const end = Date.now() + ms;
    while (!condition() && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 50));
  };

  it('sends a confirmed booking notice again, with the same body, until the service accepts it, then no more', async () => {
    const { url, received } = await startService(2);
    const api = await boot(url);
    const { bookingId } = await book(api, 'instant');

    await until(() => received.length >= 3);
    await new Promise(resolve => setTimeout(resolve, 1500));
    expect(received).toHaveLength(3);
    expect(new Set(received.map(body => body.id)).size).toBe(1);
    expect(received[0]).toMatchObject({ kind: 'booking-confirmed', bookingId });
    expect(Object.keys(received[0]!).sort()).toEqual(['bookingId', 'hostId', 'id', 'kind']);
  }, 20000);

  it('notices a request, and accepting it makes no new notice', async () => {
    const { url, received } = await startService(0);
    const api = await boot(url);
    const { bookingId, host } = await book(api, 'request');

    await until(() => received.length >= 1);
    expect(received[0]).toMatchObject({ kind: 'booking-requested', bookingId });
    expect((await call(api, 'POST', `/bookings/${bookingId}/accept`, undefined, host)).status).toBe(204);
    await new Promise(resolve => setTimeout(resolve, 1000));
    expect(received).toHaveLength(1);
  }, 20000);

  it('sends nothing without NOTIFY_URL', async () => {
    const { received } = await startService(0);
    const api = await boot();
    await book(api, 'instant');
    await new Promise(resolve => setTimeout(resolve, 800));
    expect(received).toHaveLength(0);
  }, 20000);
});
