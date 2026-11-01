import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Application, createApplication } from '../app';
import { notifyUrlFromEnvironment } from './notices';

interface Reply {
  status: number;
  // The bodies are read loosely here: each test checks the shape it asserts on.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

/** One notice as the notification service received it, and when. */
interface Arrival {
  at: number;
  method: string | undefined;
  contentType: string | undefined;
  body: { id: string; kind: string; hostId: string; bookingId: string };
}

/**
 * A stand-in notification service. It records every notice it is sent and answers each one with `answer`: a status, or
 * `silent` for no answer at all.
 */
class Receiver {
  readonly arrivals: Arrival[] = [];
  answer: number | 'silent' = 204;
  url = '';
  private readonly server: Server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      this.arrivals.push({
        at: Date.now(),
        method: request.method,
        contentType: request.headers['content-type'],
        body: JSON.parse(raw),
      });
      if (this.answer !== 'silent') {
        response.writeHead(this.answer).end();
      }
    });
  });

  async listen(): Promise<void> {
    await new Promise<void>(resolve => this.server.listen(0, '127.0.0.1', resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/notify`;
  }

  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>(resolve => this.server.close(() => resolve()));
  }

  /** The notices the service received for one booking. */
  about(bookingId: string): Arrival[] {
    return this.arrivals.filter(arrival => arrival.body.bookingId === bookingId);
  }
}

const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

const DAY_MS = 86_400_000;

/** The date `days` days from today, as `YYYY-MM-DD`, in UTC: the day the server counts from. */
function daysFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

/** Resolves once `condition` holds; fails if it does not hold within `withinMs`. */
async function waitFor(condition: () => boolean, withinMs = 10_000): Promise<void> {
  const until = Date.now() + withinMs;
  while (!condition()) {
    if (Date.now() > until) {
      throw new Error('timed out waiting for the condition');
    }
    await new Promise(resolve => setTimeout(resolve, 20));
  }
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('notifying the host', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;
  let receiver: Receiver;

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-notices-'));
    databasePath = join(folder, 'openstay.db');
    receiver = new Receiver();
    await receiver.listen();
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    await receiver.close();
    rmSync(folder, { recursive: true, force: true });
  });

  /** Starts the application on the test's database, sending notices to the receiver unless `notifyUrl` says otherwise. */
  async function start(notifyUrl: string = receiver.url): Promise<Application> {
    app = await createApplication({ databasePath, notifyUrl });
    await app.start(0);
    return app;
  }

  /** Stops the application as a restart would, and starts it again on the same database. */
  async function restart(notifyUrl: string = receiver.url): Promise<Application> {
    await app?.stop();
    return start(notifyUrl);
  }

  async function request(
    method: string,
    path: string,
    { body, token, headers = {} }: { body?: unknown; token?: string; headers?: Record<string, string> } = {},
  ): Promise<Reply> {
    const sent: Record<string, string> = { ...headers };
    if (body !== undefined) {
      sent['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      sent.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers: sent,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  let accountCount = 0;
  async function accountWith(roles: string[]): Promise<string> {
    const email = `notice${++accountCount}@example.com`;
    expect((await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } })).status).toBe(
      201,
    );
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return signedIn.body.token as string;
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  /** Creates a listing for `token`, publishes it, sets its booking mode, and returns its id. */
  async function listingIn(token: string, mode: 'instant' | 'request'): Promise<string> {
    const created = await request('POST', '/listings', { token, body: DESCRIPTION });
    const id = created.body.id as string;
    await request('POST', `/listings/${id}/publish`, { token });
    expect((await request('PUT', `/listings/${id}/booking-mode`, { token, body: { mode } })).status).toBe(200);
    return id;
  }

  const stay = (listingId: string, { startsIn = 10, nights = 3, guests = 2 } = {}) => ({
    listingId,
    checkIn: daysFromToday(startsIn),
    checkOut: daysFromToday(startsIn + nights),
    guests,
  });

  async function quoteFor(token: string, listingId: string): Promise<string> {
    const asked = await request('POST', '/quotes', { token, body: stay(listingId) });
    expect(asked.status).toBe(201);
    return asked.body.id as string;
  }

  /** Books a stay for `token` and returns the booking's id, which must be given (201). */
  async function bookedStay(token: string, listingId: string, headers: Record<string, string> = {}): Promise<string> {
    const booked = await request('POST', '/bookings', {
      token,
      headers,
      body: { quoteId: await quoteFor(token, listingId) },
    });
    expect(booked.status).toBe(201);
    return booked.body.id as string;
  }

  describe('the notice of a new booking', () => {
    it('tells the host of a booking confirmed at once, as booking-confirmed, with its id and body', async () => {
      await start();
      const hostToken = await host();
      const hostId = (await request('GET', '/accounts/me', { token: hostToken })).body.id as string;
      const listing = await listingIn(hostToken, 'instant');
      const bookingId = await bookedStay(await traveller(), listing);

      await waitFor(() => receiver.about(bookingId).length === 1);
      const [notice] = receiver.about(bookingId);
      expect(notice.method).toBe('POST');
      expect(notice.contentType).toBe('application/json');
      expect(notice.body).toEqual({
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        kind: 'booking-confirmed',
        hostId,
        bookingId,
      });
    });

    it('tells the host of a request as booking-requested, and the host accepting it sends nothing more', async () => {
      await start();
      const hostToken = await host();
      const listing = await listingIn(hostToken, 'request');
      const token = await traveller();
      const bookingId = await bookedStay(token, listing);

      await waitFor(() => receiver.about(bookingId).length === 1);
      expect(receiver.about(bookingId)[0].body.kind).toBe('booking-requested');

      expect((await request('POST', `/bookings/${bookingId}/accept`, { token: hostToken })).status).toBe(200);
      await pause(300);
      expect(receiver.about(bookingId)).toHaveLength(1);
    });

    it('sends one notice per booking, however often its request is repeated with the same key', async () => {
      await start();
      const listing = await listingIn(await host(), 'instant');
      const token = await traveller();
      const quoteId = await quoteFor(token, listing);
      const headers = { 'idempotency-key': 'once-only' };
      const first = await request('POST', '/bookings', { token, headers, body: { quoteId } });
      const again = await request('POST', '/bookings', { token, headers, body: { quoteId } });
      expect(first.status).toBe(201);
      expect(again.body).toEqual(first.body);

      await waitFor(() => receiver.about(first.body.id).length === 1);
      await pause(300);
      expect(receiver.about(first.body.id)).toHaveLength(1);
    });

    it('sends nothing for a booking that was refused', async () => {
      await start();
      const token = await traveller();
      const refused = await request('POST', '/bookings', { token, body: { quoteId: 'no-such-quote' } });
      expect(refused.status).toBe(404);

      await pause(300);
      expect(receiver.arrivals).toHaveLength(0);
    });

    it('sends nothing, and writes no notice, when no service is configured', async () => {
      await start('');
      const listing = await listingIn(await host(), 'instant');
      const bookingId = await bookedStay(await traveller(), listing);
      expect(bookingId).toEqual(expect.any(String));

      await app!.stop();
      app = undefined;
      const database = new DatabaseSync(databasePath);
      const { count } = database.prepare('SELECT COUNT(*) AS count FROM notices').get() as { count: number };
      database.close();
      expect(count).toBe(0);
      expect(receiver.arrivals).toHaveLength(0);
    });
  });

  describe('until the service accepts it', () => {
    it('sends a refused notice again, with the same id and body, until it is accepted', async () => {
      receiver.answer = 503;
      await start();
      const listing = await listingIn(await host(), 'instant');
      const bookingId = await bookedStay(await traveller(), listing);

      await waitFor(() => receiver.about(bookingId).length === 3);
      receiver.answer = 204;
      await waitFor(() => receiver.about(bookingId).length === 4);
      await pause(300);

      const sent = receiver.about(bookingId);
      expect(sent).toHaveLength(4);
      expect(new Set(sent.map(arrival => arrival.body.id)).size).toBe(1);
      expect(new Set(sent.map(arrival => JSON.stringify(arrival.body))).size).toBe(1);
      // The first retry comes within a second of the refusal, and each later one within five seconds of the last.
      expect(sent[1].at - sent[0].at).toBeLessThanOrEqual(1000);
      for (let index = 1; index < sent.length; index++) {
        expect(sent[index].at - sent[index - 1].at).toBeLessThanOrEqual(5000);
      }
    });

    it('sends again when the service does not answer within two seconds', async () => {
      receiver.answer = 'silent';
      await start();
      const listing = await listingIn(await host(), 'instant');
      const bookingId = await bookedStay(await traveller(), listing);

      await waitFor(() => receiver.about(bookingId).length === 1);
      receiver.answer = 204;
      await waitFor(() => receiver.about(bookingId).length === 2);

      const [silent, retried] = receiver.about(bookingId);
      expect(retried.at - silent.at).toBeGreaterThanOrEqual(2000);
      expect(retried.at - silent.at).toBeLessThanOrEqual(4000);
      expect(retried.body).toEqual(silent.body);
    });

    it('does not send a notice again once the service has accepted it', async () => {
      await start();
      const listing = await listingIn(await host(), 'instant');
      const bookingId = await bookedStay(await traveller(), listing);
      await waitFor(() => receiver.about(bookingId).length === 1);

      await pause(1500);
      expect(receiver.about(bookingId)).toHaveLength(1);
    });

    it('does not send an accepted notice again after a restart on the same database', async () => {
      await start();
      const listing = await listingIn(await host(), 'instant');
      const bookingId = await bookedStay(await traveller(), listing);
      await waitFor(() => receiver.about(bookingId).length === 1);

      await restart();
      await pause(1500);
      expect(receiver.about(bookingId)).toHaveLength(1);
    });

    it('keeps a notice the service has not accepted through a stop, and sends it after the start with the same id', async () => {
      receiver.answer = 503;
      await start();
      const listing = await listingIn(await host(), 'instant');
      const bookingId = await bookedStay(await traveller(), listing);
      await waitFor(() => receiver.about(bookingId).length === 2);

      const refused = receiver.about(bookingId).length;
      receiver.answer = 204;
      await restart();
      await waitFor(() => receiver.about(bookingId).length > refused);
      await pause(1500);

      const sent = receiver.about(bookingId);
      expect(new Set(sent.map(arrival => arrival.body.id)).size).toBe(1);
      expect(sent.length).toBe(refused + 1);
    });

    it('sends a notice the service had not accepted when the server stopped, once the next start comes', async () => {
      receiver.answer = 'silent';
      await start();
      const listing = await listingIn(await host(), 'instant');
      const bookingId = await bookedStay(await traveller(), listing);
      await waitFor(() => receiver.about(bookingId).length === 1);

      const stopping = Date.now();
      await app!.stop();
      app = undefined;
      // Stopping does not wait for the silent service: the notice stays unaccepted, for the next start.
      expect(Date.now() - stopping).toBeLessThan(1000);

      receiver.answer = 204;
      await start();
      await waitFor(() => receiver.about(bookingId).length === 2);
      expect(receiver.about(bookingId)[1].body.id).toBe(receiver.about(bookingId)[0].body.id);
    });
  });

  describe('the notification URL', () => {
    it('reads no service from an unset or blank NOTIFY_URL', () => {
      expect(notifyUrlFromEnvironment(undefined)).toBeUndefined();
      expect(notifyUrlFromEnvironment('')).toBeUndefined();
      expect(notifyUrlFromEnvironment('   ')).toBeUndefined();
    });

    it('reads an http or https URL, and refuses anything else, so the application does not start', async () => {
      expect(notifyUrlFromEnvironment('https://notify.example.com/hook')).toBe('https://notify.example.com/hook');
      expect(notifyUrlFromEnvironment(' http://127.0.0.1:9/notify ')).toBe('http://127.0.0.1:9/notify');
      for (const bad of ['ftp://notify.example.com/hook', 'notify.example.com', 'not a url']) {
        expect(() => notifyUrlFromEnvironment(bad)).toThrow('NOTIFY_URL must be an http or https URL');
        await expect(createApplication({ databasePath, notifyUrl: bad })).rejects.toThrow(
          'NOTIFY_URL must be an http or https URL',
        );
      }
    });
  });
});
