import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Booking → Notifications (feature 97). A calendar event that shares nights with a confirmed stay is a conflict: Booking announces it,
 * and the listing's host is owed one notice, which Notifications sends through the notice service at NOTIFY_URL. The notice carries the
 * conflict's id, which Booking keeps for its calendar, its event and its booking, so it is sent once: a sweep that repeats the conflict,
 * or an event that leaves the stay's nights and comes back, owes nothing new. The conflict is read through the API by the host.
 */
const DAY_MS = 86_400_000;
const day = (offset: number) => new Date(Date.now() + offset * DAY_MS).toISOString().slice(0, 10);
const ical = (offset: number) => day(offset).replace(/-/g, '');

/** Every notice the stand-in service was offered: it refuses the first offer of each notice (503) and accepts the next (202). */
type Offer = { id: string; kind: string; bookingId?: string; uid?: string; answered: number };
const offers: Offer[] = [];
const refused = new Set<string>();
let notifyServer: Server;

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

let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  notifyServer = createServer((request, response) => {
    let body = '';
    request.on('data', chunk => (body += chunk));
    request.on('end', () => {
      const notice = JSON.parse(body) as Omit<Offer, 'answered'>;
      const answered = refused.has(notice.id) ? 202 : 503;
      refused.add(notice.id);
      offers.push({ ...notice, answered });
      response.writeHead(answered).end();
    });
  });
  await new Promise<void>(resolve => notifyServer.listen(0, '127.0.0.1', resolve));
  const notifyUrl = `http://127.0.0.1:${(notifyServer.address() as AddressInfo).port}/notify`;

  outsideServer = createServer((req, res) => {
    const answer = outside.get(req.url ?? '') ?? { status: 404, body: 'Not found' };
    res.writeHead(answer.status, { 'content-type': 'text/calendar' }).end(answer.body);
  });
  await new Promise<void>(resolve => outsideServer.listen(0, '127.0.0.1', resolve));
  localCalendars = `http://127.0.0.1:${(outsideServer.address() as AddressInfo).port}`;
  outsideUrl = 'https://calendars.example';

  app = await createApplication({ calendarNetwork, notifyUrl, jobsIntervalSeconds: 1 });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});

afterAll(async () => {
  await app.stop();
  await new Promise(resolve => notifyServer.close(resolve));
  await new Promise(resolve => outsideServer.close(resolve));
});

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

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

/** An account made through the API: the id its creation answered, and the token it signs in with. */
async function account(email: string, roles: string[]): Promise<{ id: string; token: string }> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  const made = await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return { id: made.result as unknown as string, token: ((await login.json()) as { token: string }).token };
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

const calendarOf = (...events: [string, number, number?][]) =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    ...events.flatMap(([uid, start, end]) => [
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTART;VALUE=DATE:${ical(start)}`,
      ...(end !== undefined ? [`DTEND;VALUE=DATE:${ical(end)}`] : []),
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
    '',
  ].join('\r\n');

type Conflict = { bookingId: string; url: string; uid: string; from: string; to: string };
async function conflicts(listingId: string, token: string): Promise<Conflict[]> {
  const response = await request('GET', `/listings/${listingId}/calendar-conflicts`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Conflict[];
}

/** Waits until the conflicts the API answers are the expected ones, as the sweep finds them. */
async function conflictsUntil(listingId: string, token: string, expected: number): Promise<Conflict[]> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const found = await conflicts(listingId, token);
    if (found.length === expected) return found;
    await sleep(100);
  }
  throw new Error(`The conflicts never became ${expected}`);
}

/** The notices owed for one booking and event, as the service was offered them. */
const offeredFor = (bookingId: string, uid: string) =>
  offers.filter(offer => offer.kind === 'calendar-conflict' && offer.bookingId === bookingId && offer.uid === uid);

/** Waits until the service has accepted the notice of one booking and event, then gives the delivery one more round. */
async function acceptedFor(bookingId: string, uid: string): Promise<Offer> {
  for (let attempt = 0; attempt < 300; attempt++) {
    const accepted = offeredFor(bookingId, uid).find(offer => offer.answered === 202);
    if (accepted) return accepted;
    await sleep(100);
  }
  throw new Error('The notice was never accepted');
}

describe('Booking → Notifications: a calendar conflict owes the host one notice, sent once', () => {
  it('is told to the host once, under the conflict’s id, and not again when the event repeats, moves away and comes back', async () => {
    const { token: host } = await account('host-conflict-1@example.com', ['host']);
    const { token: traveller } = await account('traveller-conflict-1@example.com', ['traveller']);
    const listingId = await publishedListing(host);

    // The stay is booked first: an event over its nights is a conflict, not a block.
    const quoted = await command(
      'POST',
      '/quotes',
      { listingId, checkIn: day(40), checkOut: day(43), guests: 2 },
      traveller,
    );
    const booked = await command('POST', '/bookings', { quoteId: quoted.result!.id }, traveller);
    const bookingId = booked.result!.id;

    const url = `${outsideUrl}/clash.ics`;
    outside.set('/clash.ics', { status: 200, body: calendarOf(['clash-1', 41, 42]) });
    expect((await command('PUT', `/listings/${listingId}/imported-calendars`, { urls: [url] }, host)).status).toBe(
      'SUCCESS',
    );

    // The conflict is listed as it is now: the event's nights, which the stay shares.
    const [found] = await conflictsUntil(listingId, host, 1);
    expect(found).toEqual({ bookingId, url, uid: 'clash-1', from: day(41), to: day(42) });
    // The traveller is neither the host nor an organisation member: the listing is not there for them.
    expect((await request('GET', `/listings/${listingId}/calendar-conflicts`, undefined, traveller)).status).toBe(404);

    // The host is told: refused once, then accepted, under the same id the conflict's notice was made with.
    const accepted = await acceptedFor(bookingId, 'clash-1');
    expect(accepted).toMatchObject({
      kind: 'calendar-conflict',
      bookingId,
      listingId,
      url,
      uid: 'clash-1',
      from: day(41),
      to: day(42),
      lang: expect.any(String),
    });
    const made = offeredFor(bookingId, 'clash-1');
    expect(made.map(offer => offer.answered)).toEqual([503, 202]);
    expect(new Set(made.map(offer => offer.id))).toEqual(new Set([accepted.id]));

    // The event moves off the stay's nights: no conflict, and nothing is owed.
    outside.set('/clash.ics', { status: 200, body: calendarOf(['clash-1', 60, 61]) });
    await conflictsUntil(listingId, host, 0);

    // The event comes back over the same nights: the conflict is listed again, and the host is not told a second time.
    outside.set('/clash.ics', { status: 200, body: calendarOf(['clash-1', 41, 42]) });
    await conflictsUntil(listingId, host, 1);
    await sleep(1500);
    expect(offeredFor(bookingId, 'clash-1')).toHaveLength(2);
  });
});

describe('Accounts → Notifications: a conflict’s notice is in the host’s language, for the host the account answered', () => {
  it('names the host by the id its account was answered, in the language the host set through the account', async () => {
    const host = await account('host-conflict-2@example.com', ['host']);
    const traveller = await account('traveller-conflict-2@example.com', ['traveller']);
    expect((await command('PUT', '/accounts/me/language', { language: 'de' }, host.token)).status).toBe('SUCCESS');
    const listingId = await publishedListing(host.token);

    const quoted = await command(
      'POST',
      '/quotes',
      { listingId, checkIn: day(50), checkOut: day(53), guests: 2 },
      traveller.token,
    );
    const bookingId = (await command('POST', '/bookings', { quoteId: quoted.result!.id }, traveller.token)).result!.id;

    const url = `${outsideUrl}/language.ics`;
    outside.set('/language.ics', { status: 200, body: calendarOf(['language-1', 51, 52]) });
    await command('PUT', `/listings/${listingId}/imported-calendars`, { urls: [url] }, host.token);

    const accepted = await acceptedFor(bookingId, 'language-1');
    expect(accepted).toMatchObject({ kind: 'calendar-conflict', hostId: host.id, bookingId, lang: 'de' });
  });
});
