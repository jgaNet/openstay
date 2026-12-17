import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The conflicts of a listing's calendar over HTTP (feature 97): a host links an outside calendar whose event shares nights with a
 * confirmed stay; the booking stands, and the sweep lists the conflict until the event moves away or the stay is cancelled.
 */
const DAY_MS = 86_400_000;
const day = (offset: number) => new Date(Date.now() + offset * DAY_MS).toISOString().slice(0, 10);
const ical = (offset: number) => day(offset).replace(/-/g, '');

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
  outsideServer = createServer((req, res) => {
    const answer = outside.get(req.url ?? '') ?? { status: 404, body: 'Not found' };
    res.writeHead(answer.status, { 'content-type': 'text/calendar' }).end(answer.body);
  });
  await new Promise<void>(resolve => outsideServer.listen(0, '127.0.0.1', resolve));
  localCalendars = `http://127.0.0.1:${(outsideServer.address() as AddressInfo).port}`;
  outsideUrl = 'https://calendars.example';

  app = await createApplication({ calendarNetwork, jobsIntervalSeconds: 1 });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
  await new Promise(resolve => outsideServer.close(resolve));
});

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

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: { id: string }; error?: string };
async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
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

/** A stay from `checkIn` to `checkOut` (offsets from today), booked by the traveller, which is confirmed at once. */
async function bookedStay(traveller: string, listingId: string, checkIn: number, checkOut: number): Promise<string> {
  const quoted = await command(
    'POST',
    '/quotes',
    { listingId, checkIn: day(checkIn), checkOut: day(checkOut), guests: 2 },
    traveller,
  );
  const booked = await command('POST', '/bookings', { quoteId: quoted.result!.id }, traveller);
  expect(booked.status).toBe('SUCCESS');
  return booked.result!.id;
}

type Conflict = { bookingId: string; url: string; uid: string; from: string; to: string };
async function conflicts(id: string, token?: string): Promise<{ status: number; body: Conflict[] }> {
  const response = await request('GET', `/listings/${id}/calendar-conflicts`, undefined, token);
  return { status: response.status, body: response.status === 200 ? ((await response.json()) as Conflict[]) : [] };
}

/** Waits for the sweep to fetch every address after `since`: each was attempted since then. */
async function swept(id: string, token: string, since = new Date().toISOString()): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const response = await request('GET', `/listings/${id}/imported-calendars`, undefined, token);
    const list = (await response.json()) as { lastAttemptAt: string | null }[];
    if (list.every(each => each.lastAttemptAt !== null && each.lastAttemptAt > since)) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('The sweep never ran');
}

describe('Calendar conflicts', () => {
  it('lists an imported event on a confirmed stay until the event moves away or the stay is cancelled', async () => {
    const host = await account('host-conflict-1@example.com', ['host']);
    const traveller = await account('traveller-conflict-1@example.com', ['traveller']);
    const stranger = await account('stranger-conflict-1@example.com', ['traveller']);
    const id = await publishedListing(host);
    const bookingId = await bookedStay(traveller, id, 40, 43);

    outside.set('/clash.ics', { status: 200, body: calendarOf(['clash', 41, 44]) });
    const url = `${outsideUrl}/clash.ics`;
    expect((await command('PUT', `/listings/${id}/imported-calendars`, { urls: [url] }, host)).status).toBe('SUCCESS');
    await swept(id, host);

    expect(await conflicts(id, host)).toEqual({
      status: 200,
      body: [{ bookingId, url, uid: 'clash', from: day(41), to: day(44) }],
    });
    expect((await conflicts(id, traveller)).status).toBe(404);
    expect((await conflicts(id, stranger)).status).toBe(404);
    expect((await conflicts(id)).status).toBe(401);

    // The event moves away: no conflict from the sweep that saw it; it comes back, and it is the same conflict.
    outside.set('/clash.ics', { status: 200, body: calendarOf(['clash', 50, 52]) });
    await swept(id, host);
    expect((await conflicts(id, host)).body).toEqual([]);
    outside.set('/clash.ics', { status: 200, body: calendarOf(['clash', 41, 44]) });
    await swept(id, host);
    expect((await conflicts(id, host)).body).toEqual([{ bookingId, url, uid: 'clash', from: day(41), to: day(44) }]);

    // The stay is cancelled: the conflict ends at once, the booking's nights being no longer its own.
    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe('SUCCESS');
    expect((await conflicts(id, host)).body).toEqual([]);
  });
});
