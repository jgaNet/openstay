import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Booking → Notifications (the calendar-sync-health storm). An outside calendar a listing follows that has gone six hours without a
 * successful read has stopped answering: Booking announces it once per outage, and the first read after it once, and the listing's host
 * is owed one notice for each, which Notifications sends through the notice service at NOTIFY_URL. Six hours pass between two servers
 * started on the same database, the second with `CLOCK_OFFSET_DAYS` one day later, so the link is older than six hours at its sweep.
 */
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Every notice the stand-in service was offered; it accepts each. */
type Offer = { id: string; kind: string; hostId?: string; listingId?: string; [field: string]: unknown };
const offers: Offer[] = [];
let notifyServer: Server;
let notifyUrl: string;

/** The outside calendar, by path: a status and a body. */
const outside = new Map<string, { status: number; body: string }>();
let outsideServer: Server;
let outsideUrl: string;
/** Where the outside calendars really answer: this machine, behind the public name the guarded fetch is shown (ADR 157). */
let localCalendars: string;
const calendarNetwork = {
  resolve: async () => ['93.184.216.34'],
  fetch: ((input: string | URL | Request, init?: RequestInit) =>
    fetch(String(input).replace('https://calendars.example', localCalendars), init)) as typeof fetch,
};

let databaseUrl: string;
let app: FastifyApplication | null = null;
let api: string;

async function start(clockOffsetDays: number) {
  if (app) await app.stop();
  app = await createApplication({ calendarNetwork, databaseUrl, notifyUrl, jobsIntervalSeconds: 1, clockOffsetDays });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
}

beforeAll(async () => {
  notifyServer = createServer((request, response) => {
    let body = '';
    request.on('data', chunk => (body += chunk));
    request.on('end', () => {
      offers.push(JSON.parse(body) as Offer);
      response.writeHead(202).end();
    });
  });
  await new Promise<void>(resolve => notifyServer.listen(0, '127.0.0.1', resolve));
  notifyUrl = `http://127.0.0.1:${(notifyServer.address() as AddressInfo).port}/notify`;

  outsideServer = createServer((req, res) => {
    const answer = outside.get(req.url ?? '') ?? { status: 404, body: 'Not found' };
    res.writeHead(answer.status, { 'content-type': 'text/calendar' }).end(answer.body);
  });
  await new Promise<void>(resolve => outsideServer.listen(0, '127.0.0.1', resolve));
  localCalendars = `http://127.0.0.1:${(outsideServer.address() as AddressInfo).port}`;
  outsideUrl = 'https://calendars.example';
});

beforeEach(async () => {
  databaseUrl = await createEphemeralUrl();
});

afterEach(async () => {
  if (app) await app.stop();
  app = null;
});

afterAll(async () => {
  await new Promise(resolve => notifyServer.close(resolve));
  await new Promise(resolve => outsideServer.close(resolve));
});

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; error?: string; result?: { id: string } };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await sleep(5);
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

const password = 'a-long-password';

/** An account made through the API: the id its creation answered, and the token it signs in with. */
async function account(email: string, roles: string[]): Promise<{ id: string; token: string }> {
  const accepted = await request('POST', '/accounts', { email, password, roles });
  const made = await settled(((await accepted.json()) as { operationId: string }).operationId);
  return { id: made.result as unknown as string, token: await signIn(email) };
}

async function signIn(email: string): Promise<string> {
  const login = await request('POST', '/accounts/login', { email, password });
  return ((await login.json()) as { token: string }).token;
}

async function publishedListing(token: string): Promise<string> {
  const drafted = await command(
    'POST',
    '/listings',
    {
      title: 'A place',
      city: 'Lisbon',
      capacity: 2,
      nightlyPrice: 10000,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
    },
    token,
  );
  const id = drafted.result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

type Imported = { url: string; lastAttemptAt: string | null; lastSyncAt: string | null; reason: string | null };

/** Waits until the sweep has fetched the listing's calendar and its reason is the one expected. */
async function sweptTo(listingId: string, token: string, reason: string | null): Promise<Imported> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const response = await request('GET', `/listings/${listingId}/imported-calendars`, undefined, token);
    const [link] = (await response.json()) as Imported[];
    if (link && link.lastAttemptAt !== null && link.reason === reason) return link;
    await sleep(100);
  }
  throw new Error(`The sweep never read the reason ${reason}`);
}

/** The notices of one kind offered for one listing. */
const offeredFor = (listingId: string, kind: string) =>
  offers.filter(offer => offer.kind === kind && offer.listingId === listingId);

async function offeredUntil(listingId: string, kind: string): Promise<Offer> {
  for (let attempt = 0; attempt < 300; attempt++) {
    const [offer] = offeredFor(listingId, kind);
    if (offer) return offer;
    await sleep(100);
  }
  throw new Error(`No ${kind} notice was ever offered`);
}

describe('Booking → Notifications', () => {
  it('tells the host once that the calendar of the listing they linked stopped answering, and once that it answers again', async () => {
    await start(0);
    const host = await account('host-sync-health-1@example.com', ['host']);
    const listingId = await publishedListing(host.token);

    const url = `${outsideUrl}/silent.ics`;
    outside.set('/silent.ics', { status: 503, body: 'down' });
    expect(
      (await command('PUT', `/listings/${listingId}/imported-calendars`, { urls: [url] }, host.token)).status,
    ).toBe('SUCCESS');
    // Linked just now: it does not answer, and the host is not told yet.
    expect(await sweptTo(listingId, host.token, 'unreachable')).toMatchObject({ url, lastSyncAt: null });
    await sleep(1500);
    expect(offeredFor(listingId, 'outside-calendar-stopped')).toEqual([]);

    // A day later, the link has gone more than six hours without a read: the host of that listing is told, once.
    outside.set('/silent.ics', { status: 200, body: '<html>We moved</html>' });
    await start(1);
    const token = await signIn('host-sync-health-1@example.com');
    const stopped = await offeredUntil(listingId, 'outside-calendar-stopped');
    expect(stopped).toMatchObject({
      hostId: host.id,
      listingId,
      url,
      reason: 'notACalendar',
      lastAnsweredAt: null,
      lang: expect.any(String),
    });
    expect((await sweptTo(listingId, token, 'notACalendar')).lastSyncAt).toBeNull();
    await sleep(2500);
    expect(offeredFor(listingId, 'outside-calendar-stopped')).toHaveLength(1);

    // It answers again: the reason is cleared, and the host is told once that the outage is over.
    outside.set('/silent.ics', { status: 200, body: 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n' });
    const read = await sweptTo(listingId, token, null);
    expect(read.lastSyncAt).not.toBeNull();
    const again = await offeredUntil(listingId, 'outside-calendar-answering');
    expect(again).toMatchObject({ hostId: host.id, listingId, url, reason: 'notACalendar' });
    expect(again.id).not.toBe(stopped.id);
    await sleep(2500);
    expect(offeredFor(listingId, 'outside-calendar-answering')).toHaveLength(1);
    expect(offeredFor(listingId, 'outside-calendar-stopped')).toHaveLength(1);
  });
});

describe('Accounts → Notifications', () => {
  it('tells the host the account answered, in the language the host set through the account', async () => {
    await start(0);
    const host = await account('host-sync-health-2@example.com', ['host']);
    expect((await command('PUT', '/accounts/me/language', { language: 'fr' }, host.token)).status).toBe('SUCCESS');
    const listingId = await publishedListing(host.token);
    outside.set('/gone.ics', { status: 404, body: 'Not found' });
    await command('PUT', `/listings/${listingId}/imported-calendars`, { urls: [`${outsideUrl}/gone.ics`] }, host.token);
    await sweptTo(listingId, host.token, 'unreachable');

    await start(1);
    expect(await offeredUntil(listingId, 'outside-calendar-stopped')).toMatchObject({
      hostId: host.id,
      reason: 'unreachable',
      lang: 'fr',
    });
  });
});
