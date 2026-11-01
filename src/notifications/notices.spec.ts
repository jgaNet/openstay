import { createServer, Server } from 'node:http';
import { freePort, killServer, startServer, startTestApplication, temporaryDatabase, TestClient } from '../testing';
import { retryDelayMs } from './notices';

const DAY = 24 * 60 * 60 * 1000;
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

type Answer = 'accept' | 'refuse' | 'hang';
interface Received {
  body: { id: string; kind: string; hostId: string; bookingId: string };
  at: number;
  answer: Answer;
}

/** A stand-in for the notification service: answers each notice as `decide` says and keeps what it got. */
class FakeService {
  readonly received: Received[] = [];
  decide: (body: Received['body'], attempt: number) => Answer = () => 'accept';
  private server!: Server;
  url = '';

  async start(port = 0) {
    this.server = createServer((request, response) => {
      let text = '';
      request.on('data', chunk => (text += chunk));
      request.on('end', () => {
        const body = JSON.parse(text);
        const attempt = this.received.filter(r => r.body.id === body.id).length + 1;
        const answer = this.decide(body, attempt);
        this.received.push({ body, at: Date.now(), answer });
        if (answer === 'accept') response.writeHead(202).end();
        else if (answer === 'refuse') response.writeHead(503).end();
        else setTimeout(() => response.writeHead(200).end(), 2600).unref();
      });
    });
    await new Promise<void>(resolve => this.server.listen(port, '127.0.0.1', resolve));
    const { port: listening } = this.server.address() as { port: number };
    this.url = `http://127.0.0.1:${listening}/notices`;
  }

  accepted() {
    return this.received.filter(r => r.answer === 'accept');
  }

  async until(condition: () => boolean, ms = 15_000) {
    const end = Date.now() + ms;
    while (!condition()) {
      if (Date.now() > end) throw new Error('timed out waiting for notices');
      await pause(50);
    }
  }

  async stop() {
    this.server.closeAllConnections();
    await new Promise(resolve => this.server.close(resolve));
  }
}

describe('notices to hosts', () => {
  let service: FakeService;
  let client: TestClient;

  async function account(email: string, roles: string[]): Promise<{ token: string; id: string }> {
    const { id } = (await client.request('POST', '/accounts', { email, password: 'secret-pass', roles })).body;
    const { token } = (await client.request('POST', '/accounts/login', { email, password: 'secret-pass' })).body;
    return { id, token };
  }
  async function listing(host: string, mode: 'instant' | 'request') {
    const description = { title: 'Loft', city: 'Lyon', capacity: 2, nightlyPrice: 9000, cleaningFee: 0 };
    const { id } = (await client.request('POST', '/listings', { ...description, cancellationPolicy: 'strict' }, host))
      .body;
    await client.request('POST', `/listings/${id}/publish`, undefined, host);
    if (mode === 'request') await client.request('PUT', `/listings/${id}/booking-mode`, { mode }, host);
    return id as string;
  }
  async function quote(listingId: string, traveller: string, from: number): Promise<string> {
    const stay = { listingId, checkIn: inDays(from), checkOut: inDays(from + 2), guests: 1 };
    return (await client.request('POST', '/quotes', stay, traveller)).body.id;
  }
  async function book(listingId: string, traveller: string, from: number, key?: string, quoteId?: string) {
    quoteId ??= await quote(listingId, traveller, from);
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      authorization: `Bearer ${traveller}`,
    };
    if (key) headers['idempotency-key'] = key;
    const response = await fetch(`${client.app.address}/v1/bookings`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ quoteId }),
    });
    return { status: response.status, id: (await response.json()).id as string };
  }

  beforeEach(async () => {
    service = new FakeService();
    await service.start();
  });
  afterEach(async () => {
    await client.close();
    await service.stop();
  });

  it('tells the host of a confirmed booking and of a request, once each, and not of an acceptance', async () => {
    client = await startTestApplication(undefined, { notifyUrl: service.url });
    const host = await account('host@example.com', ['host']);
    const traveller = await account('t@example.com', ['traveller']);
    const instant = await listing(host.token, 'instant');
    const onRequest = await listing(host.token, 'request');

    const quoteId = await quote(instant, traveller.token, 10);
    const confirmed = await book(instant, traveller.token, 10, 'k', quoteId);
    expect(confirmed.status).toBe(201);
    expect((await book(instant, traveller.token, 10, 'k', quoteId)).status).toBe(200);
    const requested = await book(onRequest, traveller.token, 10);
    await service.until(() => service.accepted().length === 2);
    expect(await client.request('POST', `/bookings/${requested.id}/accept`, undefined, host.token)).toMatchObject({
      status: 200,
    });
    await pause(800);

    const bodies = service.received.map(r => r.body);
    expect(bodies).toHaveLength(2);
    expect(bodies).toEqual(
      expect.arrayContaining([
        { id: expect.any(String), kind: 'booking-confirmed', hostId: host.id, bookingId: confirmed.id },
        { id: expect.any(String), kind: 'booking-requested', hostId: host.id, bookingId: requested.id },
      ]),
    );
    expect(new Set(bodies.map(b => b.id)).size).toBe(2);
    expect(bodies.map(b => b.id)).not.toContain(confirmed.id);
  });

  it('sends a refused or unanswered notice again, the same, soon enough, until it is accepted', async () => {
    service.decide = (_, attempt) => (attempt === 2 ? 'hang' : attempt <= 5 ? 'refuse' : 'accept');
    client = await startTestApplication(undefined, { notifyUrl: service.url });
    const host = await account('host@example.com', ['host']);
    const traveller = await account('t@example.com', ['traveller']);
    await book(await listing(host.token, 'instant'), traveller.token, 10);

    await service.until(() => service.accepted().length === 1, 25_000);
    await pause(retryDelayMs(1) + 500);
    const attempts = service.received;
    expect(attempts).toHaveLength(6);
    expect(new Set(attempts.map(a => JSON.stringify(a.body))).size).toBe(1);
    // When each attempt ended: a refusal at once, an unanswered one after the 2s the service is given.
    const ended = attempts.map(a => a.at + (a.answer === 'hang' ? 2000 : 0));
    expect(attempts[1].at - ended[0]).toBeLessThanOrEqual(1000);
    for (let i = 2; i < attempts.length; i++) expect(attempts[i].at - ended[i - 1]).toBeLessThanOrEqual(5000);
    expect(attempts[2].at - attempts[1].at).toBeGreaterThanOrEqual(1900);
  }, 40_000);

  it('sends nothing without a notification service', async () => {
    client = await startTestApplication(undefined, { notifyUrl: undefined });
    const host = await account('host@example.com', ['host']);
    const traveller = await account('t@example.com', ['traveller']);
    expect((await book(await listing(host.token, 'instant'), traveller.token, 10)).status).toBe(201);
    await pause(500);
    expect(service.received).toHaveLength(0);
    expect(client.app.database.prepare('SELECT COUNT(*) AS n FROM notices').get()).toEqual({ n: 0 });
  });
});

describe('notices across crashes', () => {
  it('has every recorded booking’s notice accepted in the end, under one id per booking', async () => {
    const database = temporaryDatabase();
    const service = new FakeService();
    service.decide = () => 'refuse';
    await service.start();
    const port = await freePort();
    const base = `http://127.0.0.1:${port}/v1`;
    const call = async (path: string, body?: unknown, token?: string) => {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (token) headers.authorization = `Bearer ${token}`;
      const response = await fetch(`${base}${path}`, { method: 'POST', headers, body: JSON.stringify(body ?? {}) });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : undefined };
    };
    let server = await startServer(database.path, port, { NOTIFY_URL: service.url });
    try {
      await call('/accounts', { email: 'h@example.com', password: 'secret-pass', roles: ['host'] });
      const host = (await call('/accounts/login', { email: 'h@example.com', password: 'secret-pass' })).body.token;
      await call('/accounts', { email: 't@example.com', password: 'secret-pass', roles: ['traveller'] });
      const traveller = (await call('/accounts/login', { email: 't@example.com', password: 'secret-pass' })).body.token;
      const description = { title: 'Loft', city: 'Lyon', capacity: 2, nightlyPrice: 9000, cleaningFee: 0 };
      const listingId = (await call('/listings', { ...description, cancellationPolicy: 'strict' }, host)).body.id;
      await call(`/listings/${listingId}/publish`, undefined, host);

      const booked: string[] = [];
      for (let i = 0; i < 6; i++) {
        const stay = { listingId, checkIn: inDays(10 + 2 * i), checkOut: inDays(11 + 2 * i), guests: 1 };
        const quote = (await call('/quotes', stay, traveller)).body.id;
        const booking = await call('/bookings', { quoteId: quote }, traveller);
        expect(booking.status).toBe(201);
        booked.push(booking.body.id);
        // The service starts accepting while bookings are still being made: some are sent before the crash.
        if (i === 2) service.decide = (_, attempt) => (attempt % 2 ? 'refuse' : 'accept');
      }
      await killServer(server);
      server = await startServer(database.path, port, { NOTIFY_URL: service.url });
      await killServer(server);
      service.decide = () => 'accept';
      server = await startServer(database.path, port, { NOTIFY_URL: service.url });

      await service.until(() => new Set(service.accepted().map(r => r.body.bookingId)).size === booked.length);
      await pause(1000);
      const idsByBooking = new Map<string, Set<string>>();
      for (const { body } of service.received) {
        idsByBooking.set(body.bookingId, (idsByBooking.get(body.bookingId) ?? new Set()).add(body.id));
      }
      expect([...idsByBooking.keys()].sort()).toEqual([...booked].sort());
      for (const ids of idsByBooking.values()) expect(ids.size).toBe(1);
    } finally {
      await killServer(server);
      await service.stop();
      database.remove();
    }
  }, 60_000);
});
