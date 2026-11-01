import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Application, createApplication } from '../app';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
type Body = any;
interface Reply {
  status: number;
  body: Body;
}
interface Signed {
  id: string;
  token: string;
}
/** What the notification service answers: a status, or silence (no answer at all). */
type Answer = number | 'silent';
interface Received {
  at: number;
  body: Body;
}

const PASSWORD = 'correct horse';
const description = {
  title: 'Sunny loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

const DAY_MS = 24 * 60 * 60 * 1000;
/** `YYYY-MM-DD` for the day `days` after today, in UTC. */
function dayFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Waits until `condition` holds, or fails after `withinMs`. */
async function until(condition: () => boolean, withinMs = 6000): Promise<void> {
  const end = Date.now() + withinMs;
  while (!condition()) {
    if (Date.now() > end) {
      throw new Error('the condition did not hold in time');
    }
    await sleep(20);
  }
}

/**
 * The notification service, as a test double: it records each notice it is sent, and answers with `answer` unless
 * `queued` answers come first, one per notice.
 */
interface Service {
  readonly url: string;
  readonly received: Received[];
  answer: Answer;
  readonly queued: Answer[];
  close(): Promise<void>;
}

async function startService(): Promise<Service> {
  const received: Received[] = [];
  const queued: Answer[] = [];
  const server: Server = createServer((request, response) => {
    let text = '';
    request.setEncoding('utf8');
    request.on('data', chunk => {
      text += chunk;
    });
    request.on('end', () => {
      received.push({ at: Date.now(), body: JSON.parse(text) });
      const answer = queued.shift() ?? service.answer;
      if (answer !== 'silent') {
        response.writeHead(answer).end();
      }
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  const service: Service = {
    url: `http://127.0.0.1:${port}/notify`,
    received,
    answer: 200,
    queued,
    close: () =>
      new Promise<void>(resolve => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
  return service;
}

/** Sends a request to `on`, the server it is addressed to, and reads its JSON answer. */
async function call(on: Application, method: string, path: string, body?: unknown, token?: string): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (token !== undefined) {
    headers.authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${on.address}/${on.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
}

async function signInAt(on: Application, email: string, roles: string[]): Promise<Signed> {
  await call(on, 'POST', '/accounts', { email, password: PASSWORD, roles });
  const login = await call(on, 'POST', '/accounts/login', { email, password: PASSWORD });
  const me = await call(on, 'GET', '/accounts/me', undefined, login.body.token);
  return { id: me.body.id, token: login.body.token };
}

describe('notices to the host of a new booking', () => {
  let directory: string;
  let databasePath: string;
  let service: Service;
  let app: Application | undefined;
  let host: Signed;
  let traveller: Signed;

  async function stopApp(): Promise<void> {
    if (app) {
      const stopping = app;
      app = undefined;
      await stopping.stop();
    }
  }

  async function start(options: { notifyUrl?: string; bookingRequestTtlSeconds?: number } = {}): Promise<Application> {
    const started = await createApplication({ databasePath, notifyUrl: service.url, ...options });
    await started.start(0);
    app = started;
    return started;
  }

  const send = (method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) => {
    const current = app as Application;
    const sent: Record<string, string> = { ...headers };
    if (body !== undefined) {
      sent['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      sent.authorization = `Bearer ${token}`;
    }
    return fetch(`${current.address}/${current.apiPrefix}${path}`, {
      method,
      headers: sent,
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(async response => {
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : undefined } as Reply;
    });
  };

  /** A published listing of the host's, in `mode`. */
  async function listing(mode: 'instant' | 'request'): Promise<string> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 300 }, host.token);
    await send('PUT', `/listings/${id}/booking-mode`, { mode }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  }

  /** A quote for a 2-night stay from `daysAhead` days from today, made by the traveller. */
  async function quoteFor(listingId: string, daysAhead: number): Promise<string> {
    const quote = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(daysAhead), checkOut: dayFromToday(daysAhead + 2), guests: 1 },
      traveller.token,
    );
    return quote.body.id;
  }

  /** Books the stay of `quoteId` and returns the booking's id. */
  async function book(quoteId: string, headers?: Record<string, string>): Promise<string> {
    const booked = await send('POST', '/bookings', { quoteId }, traveller.token, headers);
    expect(booked.status).toBe(201);
    return booked.body.id;
  }

  beforeEach(async () => {
    directory = mkdtempSync(join(tmpdir(), 'openstay-notices-'));
    databasePath = join(directory, 'openstay.db');
    service = await startService();
    const first = await createApplication({ databasePath, notifyUrl: service.url });
    await first.start(0);
    app = first;
    host = await signInAt(first, 'host@example.com', ['host']);
    traveller = await signInAt(first, 'traveller@example.com', ['traveller']);
    await first.stop();
    app = undefined;
  });

  afterEach(async () => {
    await stopApp();
    await service.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it('tells the host of a stay confirmed at once, with the notice id, its kind, the host and the booking', async () => {
    await start();
    const bookingId = await book(await quoteFor(await listing('instant'), 10));
    await until(() => service.received.length === 1);
    const [notice] = service.received;
    expect(notice.body).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      kind: 'booking-confirmed',
      hostId: host.id,
      bookingId,
    });
  });

  it('tells the host of a request, and sends nothing more when the host accepts it', async () => {
    await start();
    const bookingId = await book(await quoteFor(await listing('request'), 10));
    await until(() => service.received.length === 1);
    expect(service.received[0].body).toMatchObject({ kind: 'booking-requested', hostId: host.id, bookingId });

    expect((await send('POST', `/bookings/${bookingId}/accept`, undefined, host.token)).status).toBe(200);
    await sleep(300);
    expect(service.received).toHaveLength(1);
  });

  it('sends a notice again, with the same body, until the service accepts it', async () => {
    service.queued.push(500, 503);
    await start();
    await book(await quoteFor(await listing('instant'), 10));
    await until(() => service.received.length === 3);
    const [first, second, third] = service.received.map(entry => entry.body);
    expect(second).toEqual(first);
    expect(third).toEqual(first);
    await sleep(300);
    expect(service.received).toHaveLength(3);
  });

  it('sends a notice again when the service does not answer within two seconds', async () => {
    service.queued.push('silent');
    await start();
    await book(await quoteFor(await listing('instant'), 10));
    await until(() => service.received.length === 2);
    const [first, second] = service.received;
    expect(second.body).toEqual(first.body);
    expect(second.at - first.at).toBeGreaterThanOrEqual(1900);
  });

  it('resends the first time within a second of a refusal, and no later than five seconds after the one before', async () => {
    service.queued.push(500, 500, 500);
    await start();
    await book(await quoteFor(await listing('instant'), 10));
    await until(() => service.received.length === 4);
    const times = service.received.map(entry => entry.at);
    const gaps = times.slice(1).map((time, index) => time - times[index]);
    expect(gaps[0]).toBeLessThan(1000);
    for (const gap of gaps) {
      expect(gap).toBeLessThanOrEqual(5000 + 200);
    }
  });

  it('keeps each booking to one notice, and a booking replayed with its idempotency key makes no second one', async () => {
    await start();
    const quoteA = await quoteFor(await listing('instant'), 10);
    const quoteB = await quoteFor(await listing('instant'), 20);
    const first = await book(quoteA, { 'idempotency-key': 'once' });
    const replayed = await book(quoteA, { 'idempotency-key': 'once' });
    const second = await book(quoteB);
    expect(replayed).toBe(first);
    await until(() => service.received.length === 2);
    await sleep(300);
    expect(service.received.map(entry => entry.body.bookingId).sort()).toEqual([first, second].sort());
    expect(new Set(service.received.map(entry => entry.body.id)).size).toBe(2);
  });

  it('tells no one of a booking that is refused', async () => {
    await start();
    const listingId = await listing('instant');
    const first = await quoteFor(listingId, 10);
    const overlapping = await quoteFor(listingId, 11);
    await book(first);
    expect((await send('POST', '/bookings', { quoteId: overlapping }, traveller.token)).status).toBe(409);
    await until(() => service.received.length === 1);
    await sleep(300);
    expect(service.received).toHaveLength(1);
  });

  it('sends nothing when NOTIFY_URL is not set, even to a service that is listening', async () => {
    const saved = process.env.NOTIFY_URL;
    delete process.env.NOTIFY_URL;
    try {
      await start({ notifyUrl: undefined });
      await book(await quoteFor(await listing('instant'), 10));
      await sleep(1200);
      expect(service.received).toHaveLength(0);
    } finally {
      if (saved !== undefined) {
        process.env.NOTIFY_URL = saved;
      }
    }
  });

  it('reads the notification service from NOTIFY_URL in the environment', async () => {
    const saved = process.env.NOTIFY_URL;
    process.env.NOTIFY_URL = service.url;
    try {
      await start({ notifyUrl: undefined });
      await book(await quoteFor(await listing('instant'), 10));
      await until(() => service.received.length === 1);
    } finally {
      if (saved === undefined) {
        delete process.env.NOTIFY_URL;
      } else {
        process.env.NOTIFY_URL = saved;
      }
    }
  });

  it('refuses a NOTIFY_URL that is not an http or https URL', async () => {
    await expect(createApplication({ databasePath, notifyUrl: 'not a url' })).rejects.toThrow('NOTIFY_URL');
    await expect(createApplication({ databasePath, notifyUrl: 'ftp://example.com/notify' })).rejects.toThrow(
      'NOTIFY_URL',
    );
  });

  it('keeps a booking whose notice was not accepted, and sends it again under the same id after a restart', async () => {
    service.answer = 'silent';
    await start();
    const bookingId = await book(await quoteFor(await listing('instant'), 10));
    await until(() => service.received.length === 1);
    // The server stops while the notice is still unaccepted: as if it had been killed then.
    await stopApp();

    service.answer = 200;
    await start();
    await until(() => acceptedNotices() === 1);
    const sends = service.received.map(entry => entry.body);
    for (const body of sends) {
      expect(body).toEqual(sends[0]);
    }
    expect(sends[0].bookingId).toBe(bookingId);

    // Accepted: a further restart sends nothing more.
    const count = service.received.length;
    await stopApp();
    await start();
    await sleep(300);
    expect(service.received).toHaveLength(count);
  });

  it('sends a notice that the service refused before a restart, under the same id, when the server starts again', async () => {
    service.answer = 500;
    await start();
    await book(await quoteFor(await listing('instant'), 10));
    await until(() => service.received.length === 1);
    await stopApp();

    service.answer = 200;
    await start();
    await until(() => acceptedNotices() === 1);
    const ids = new Set(service.received.map(entry => entry.body.id));
    expect(ids.size).toBe(1);
  });

  /** How many notices the database shows as accepted by the service. */
  function acceptedNotices(): number {
    const raw = new DatabaseSync(databasePath);
    try {
      return (raw.prepare('SELECT COUNT(*) AS n FROM notices WHERE accepted_at IS NOT NULL').get() as { n: number }).n;
    } finally {
      raw.close();
    }
  }
});
