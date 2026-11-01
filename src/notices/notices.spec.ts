import { spawn, ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApplication, Application } from '../app';

const PASSWORD = 'correct horse';
const DAY_MS = 86_400_000;
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

interface Account {
  id: string;
  token: string;
}

interface Notice {
  id: string;
  kind: string;
  hostId: string;
  bookingId: string;
}

/** A notice the fake service received, and when it arrived. */
interface Arrival {
  at: number;
  body: Notice;
  answered: 'accepted' | 'refused' | 'silent';
}

/**
 * A notification service on this machine. Each notice it receives is answered as `answer` says, given how many notices it
 * has received before: `accept` (204), `refuse` (500), or `silent` (never answered).
 */
interface Service {
  url: string;
  arrivals: Arrival[];
  close(): Promise<void>;
}

async function serviceAnswering(answer: (received: number) => 'accept' | 'refuse' | 'silent'): Promise<Service> {
  const arrivals: Arrival[] = [];
  const server: Server = createServer((request, response) => {
    let text = '';
    request.setEncoding('utf8');
    request.on('data', chunk => (text += chunk));
    request.on('end', () => {
      const outcome = answer(arrivals.length);
      const answered = outcome === 'accept' ? 'accepted' : outcome === 'refuse' ? 'refused' : 'silent';
      arrivals.push({ at: Date.now(), body: JSON.parse(text) as Notice, answered });
      if (outcome === 'silent') {
        return;
      }
      response.statusCode = outcome === 'accept' ? 204 : 500;
      response.end();
    });
  });
  await new Promise<void>(resolveListening => server.listen(0, '127.0.0.1', resolveListening));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/notify`,
    arrivals,
    close: () =>
      new Promise<void>(resolveClosed => {
        server.closeAllConnections();
        server.close(() => resolveClosed());
      }),
  };
}

let directory: string;
const started: Application[] = [];
const services: Service[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-notices-'));
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  for (const service of services.splice(0)) {
    await service.close();
  }
  rmSync(directory, { recursive: true, force: true });
});

const databasePath = () => join(directory, 'openstay.db');

async function start(notifyUrl?: string): Promise<Application> {
  const app = await createApplication({ databasePath: databasePath(), notifyUrl });
  await app.start(0);
  started.push(app);
  return app;
}

async function serviceFor(answer: (received: number) => 'accept' | 'refuse' | 'silent'): Promise<Service> {
  const service = await serviceAnswering(answer);
  services.push(service);
  return service;
}

function send(app: Application, method: string, path: string, body?: unknown, token?: string, extra = {}) {
  const headers: Record<string, string> = { ...extra };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return fetch(`${app.address}/${app.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** The date `days` after today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

const host = (app: Application) => account(app, 'host@example.com', ['host']);
const traveller = (app: Application) => account(app, 'traveller@example.com', ['traveller']);

async function published(app: Application, owner: Account, mode: 'instant' | 'request' = 'instant'): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  if (mode !== 'instant') {
    expect((await send(app, 'PUT', `/listings/${id}/booking-mode`, { mode }, owner.token)).status).toBe(200);
  }
  return id;
}

async function quoteOf(app: Application, asker: Account, listingId: string): Promise<string> {
  const response = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(10), checkOut: daysFromToday(13), guests: 2 },
    asker.token,
  );
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** Books the stay from a fresh quote and answers the booking's id, expecting it to be made. */
async function bookingOf(app: Application, booker: Account, listingId: string, key?: string): Promise<string> {
  const quoteId = await quoteOf(app, booker, listingId);
  const response = await send(
    app,
    'POST',
    '/bookings',
    { quoteId },
    booker.token,
    key === undefined ? {} : { 'idempotency-key': key },
  );
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** The notice rows in the database, read directly. */
function noticeRows(): { id: string; booking_id: string; kind: string; accepted_at: string | null }[] {
  const database = new DatabaseSync(databasePath());
  try {
    return database.prepare('SELECT id, booking_id, kind, accepted_at FROM notices').all() as unknown as {
      id: string;
      booking_id: string;
      kind: string;
      accepted_at: string | null;
    }[];
  } finally {
    database.close();
  }
}

/** Waits until `condition` holds, polling, or fails after `timeoutMs`. */
async function until(condition: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error('the condition did not come true in time');
    }
    await new Promise(resolve => setTimeout(resolve, 25));
  }
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('the notice to the host', () => {
  it('tells the host of a booking confirmed at once: its own id, the kind, the host and the booking', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start(service.url);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);

    const bookingId = await bookingOf(app, guest, listingId);

    await until(() => service.arrivals.length === 1);
    const [{ body }] = service.arrivals;
    expect(Object.keys(body).sort()).toEqual(['bookingId', 'hostId', 'id', 'kind']);
    expect(body).toEqual({ id: expect.any(String), kind: 'booking-confirmed', hostId: owner.id, bookingId });
    await until(() => noticeRows().every(row => row.accepted_at !== null));
    expect(noticeRows()).toEqual([
      { id: body.id, booking_id: bookingId, kind: 'booking-confirmed', accepted_at: expect.any(String) },
    ]);
  });

  it('tells the host of a request, and the host accepting it sends no further notice', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start(service.url);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');
    const bookingId = await bookingOf(app, guest, listingId);

    await until(() => service.arrivals.length === 1);
    expect(service.arrivals[0].body).toMatchObject({ kind: 'booking-requested', hostId: owner.id, bookingId });

    const accepted = await send(app, 'POST', `/bookings/${bookingId}/accept`, undefined, owner.token);
    expect(accepted.status).toBe(200);
    await pause(200);
    expect(noticeRows()).toHaveLength(1);
    expect(service.arrivals).toHaveLength(1);
  });

  it('makes one notice per booking: a repeated booking with the same key makes no new notice', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start(service.url);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const quoteId = await quoteOf(app, guest, listingId);
    const first = await send(app, 'POST', '/bookings', { quoteId }, guest.token, { 'idempotency-key': 'key-1' });
    expect(first.status).toBe(201);
    const bookingId = ((await first.json()) as { id: string }).id;

    const repeated = await send(app, 'POST', '/bookings', { quoteId }, guest.token, { 'idempotency-key': 'key-1' });
    expect(repeated.status).toBe(200);
    expect(((await repeated.json()) as { id: string }).id).toBe(bookingId);

    await until(() => service.arrivals.length === 1);
    expect(noticeRows().map(row => row.booking_id)).toEqual([bookingId]);
  });

  it('sends no notice for a booking that was refused, since no booking was recorded', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start(service.url);
    const owner = await host(app);
    const guest = await traveller(app);
    await published(app, owner);

    const refused = await send(app, 'POST', '/bookings', { quoteId: 'no-such-quote' }, guest.token);
    expect(refused.status).toBe(404);

    expect(noticeRows()).toEqual([]);
    expect(service.arrivals).toEqual([]);
  });

  it('is sent again, with the same id and body, after a refusal: a first resend within a second, later ones within five seconds of the last attempt', async () => {
    const service = await serviceFor(received => (received < 2 ? 'refuse' : 'accept'));
    const app = await start(service.url);
    const owner = await host(app);
    const guest = await traveller(app);
    const bookingId = await bookingOf(app, guest, await published(app, owner));

    await until(() => service.arrivals.length === 3);
    await until(() => noticeRows().every(row => row.accepted_at !== null));
    const [first, second, third] = service.arrivals;
    expect(second.body).toEqual(first.body);
    expect(third.body).toEqual(first.body);
    expect(first.body.bookingId).toBe(bookingId);
    expect(second.at - first.at).toBeLessThanOrEqual(1500);
    expect(third.at - second.at).toBeLessThanOrEqual(5500);

    // Accepted once: no further notice comes after it.
    await pause(1500);
    expect(service.arrivals).toHaveLength(3);
  });

  it('is sent again when the service does not answer within two seconds', async () => {
    const service = await serviceFor(received => (received === 0 ? 'silent' : 'accept'));
    const app = await start(service.url);
    const owner = await host(app);
    const guest = await traveller(app);
    await bookingOf(app, guest, await published(app, owner));

    await until(() => service.arrivals.length === 2, 15_000);
    const [silent, answered] = service.arrivals;
    expect(answered.body).toEqual(silent.body);
    // The attempt waits its two seconds for an answer, then the first resend follows within a second.
    expect(answered.at - silent.at).toBeGreaterThanOrEqual(1900);
    expect(answered.at - silent.at).toBeLessThanOrEqual(3600);
  });

  it('is not sent at all without NOTIFY_URL: the booking is made and no notice is kept', async () => {
    const previous = process.env.NOTIFY_URL;
    delete process.env.NOTIFY_URL;
    try {
      const app = await start();
      const owner = await host(app);
      const guest = await traveller(app);
      const bookingId = await bookingOf(app, guest, await published(app, owner));
      expect(bookingId).toEqual(expect.any(String));
      expect(noticeRows()).toEqual([]);
    } finally {
      if (previous !== undefined) process.env.NOTIFY_URL = previous;
    }
  });

  it('takes NOTIFY_URL from the environment when it is set', async () => {
    const service = await serviceFor(() => 'accept');
    const previous = process.env.NOTIFY_URL;
    process.env.NOTIFY_URL = service.url;
    try {
      const app = await createApplication({ databasePath: databasePath() });
      await app.start(0);
      started.push(app);
      const owner = await host(app);
      const guest = await traveller(app);
      await bookingOf(app, guest, await published(app, owner));
      await until(() => service.arrivals.length === 1);
    } finally {
      if (previous === undefined) delete process.env.NOTIFY_URL;
      else process.env.NOTIFY_URL = previous;
    }
  });

  it('refuses a NOTIFY_URL that is not an http or https address when the application starts', async () => {
    for (const notifyUrl of ['not a url', 'ftp://example.com/notify']) {
      await expect(createApplication({ databasePath: databasePath(), notifyUrl })).rejects.toThrow(
        'NOTIFY_URL is an http or https address',
      );
    }
  });

  it('survives a stop: a notice not yet accepted is sent when the application starts again on the same database', async () => {
    let refusing = true;
    const service = await serviceFor(() => (refusing ? 'refuse' : 'accept'));
    const first = await start(service.url);
    const owner = await host(first);
    const guest = await traveller(first);
    const bookingId = await bookingOf(first, guest, await published(first, owner));
    await until(() => service.arrivals.length >= 1);

    await first.stop();
    started.splice(started.indexOf(first), 1);
    const seenBeforeRestart = service.arrivals.length;
    await pause(1200);
    expect(service.arrivals).toHaveLength(seenBeforeRestart);

    refusing = false;
    await start(service.url);
    await until(() => service.arrivals.some(arrival => arrival.answered === 'accepted'));
    await until(() => noticeRows().every(row => row.accepted_at !== null));

    const ids = new Set(service.arrivals.map(arrival => arrival.body.id));
    expect(ids.size).toBe(1);
    expect(service.arrivals.every(arrival => arrival.body.bookingId === bookingId)).toBe(true);
    expect(noticeRows()).toHaveLength(1);
  });
});

/** The server as the command line starts it, on a port given, with the notification service given. */
function startServer(port: number, databasePathValue: string, notifyUrl: string): Promise<ChildProcess> {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PORT: String(port),
    DATABASE_PATH: databasePathValue,
    NOTIFY_URL: notifyUrl,
  };
  delete env.NODE_OPTIONS;
  const child = spawn(process.execPath, ['--import', 'tsx', resolve('src/server.ts')], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolveStarted, reject) => {
    let output = '';
    child.stdout!.on('data', chunk => {
      output += chunk;
      if (output.includes('listening on')) resolveStarted(child);
    });
    child.stderr!.on('data', chunk => (output += chunk));
    child.on('exit', code => reject(new Error(`the server stopped before listening (${code}): ${output}`)));
  });
}

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>(resolveListening => probe.listen(0, '127.0.0.1', resolveListening));
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>(resolveClosed => probe.close(() => resolveClosed()));
  return port;
}

describe('a server killed while a notice is pending', () => {
  it('has its notice accepted by the server started again on the same database, with the same id', async () => {
    let refusing = true;
    const service = await serviceFor(() => (refusing ? 'refuse' : 'accept'));
    const port = await freePort();
    const base = `http://127.0.0.1:${port}/v1`;
    const databaseFile = join(directory, 'killed.db');

    const call = async (method: string, path: string, body?: unknown, token?: string) => {
      const headers: Record<string, string> = {};
      if (body !== undefined) headers['content-type'] = 'application/json';
      if (token !== undefined) headers.authorization = `Bearer ${token}`;
      return fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    };

    let child = await startServer(port, databaseFile, service.url);
    try {
      const sign = async (email: string, roles: string[]) => {
        const signedUp = await call('POST', '/accounts', { email, password: PASSWORD, roles });
        expect(signedUp.status).toBe(201);
        const { id } = (await signedUp.json()) as { id: string };
        const signedIn = await call('POST', '/accounts/login', { email, password: PASSWORD });
        const { token } = (await signedIn.json()) as { token: string };
        return { id, token };
      };
      const owner = await sign('host@example.com', ['host']);
      const guest = await sign('traveller@example.com', ['traveller']);
      const created = await call('POST', '/listings', DESCRIPTION, owner.token);
      const listingId = ((await created.json()) as { id: string }).id;
      expect((await call('POST', `/listings/${listingId}/publish`, undefined, owner.token)).status).toBe(200);
      const quote = await call(
        'POST',
        '/quotes',
        { listingId, checkIn: daysFromToday(10), checkOut: daysFromToday(13), guests: 2 },
        guest.token,
      );
      const quoteId = ((await quote.json()) as { id: string }).id;
      const booked = await call('POST', '/bookings', { quoteId }, guest.token);
      expect(booked.status).toBe(201);
      const bookingId = ((await booked.json()) as { id: string }).id;

      await until(() => service.arrivals.length >= 1);
      const exited = new Promise(resolveExit => child.once('exit', resolveExit));
      child.kill('SIGKILL');
      await exited;

      refusing = false;
      child = await startServer(port, databaseFile, service.url);
      await until(() => service.arrivals.some(arrival => arrival.answered === 'accepted'), 15_000);

      expect(new Set(service.arrivals.map(arrival => arrival.body.id)).size).toBe(1);
      expect(service.arrivals.every(arrival => arrival.body.bookingId === bookingId)).toBe(true);
      expect(service.arrivals.every(arrival => arrival.body.kind === 'booking-confirmed')).toBe(true);
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = new Promise(resolveExit => child.once('exit', resolveExit));
        child.kill('SIGKILL');
        await exited;
      }
    }
  }, 60_000);
});
