import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The outside calendars a listing follows, over HTTP (feature 96): the host links them, the sweep fetches them every second
 * here, and the nights their events hold are blocked in the calendar, apart from the host's own blocks.
 */
const DAY_MS = 86_400_000;
const day = (offset: number) => new Date(Date.now() + offset * DAY_MS).toISOString().slice(0, 10);
const ical = (offset: number) => day(offset).replace(/-/g, '');

/** What the outside calendar server answers, by path: a status and a body. */
const outside = new Map<string, { status: number; body: string; location?: string }>();
/** The paths the outside calendar server was asked for. */
const served: string[] = [];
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
    served.push(req.url ?? '');
    const answer = outside.get(req.url ?? '') ?? { status: 404, body: 'Not found' };
    res
      .writeHead(answer.status, {
        'content-type': 'text/calendar',
        ...(answer.location ? { location: answer.location } : {}),
      })
      .end(answer.body);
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

async function settled(operationId: string, token?: string): Promise<{ status: string; error?: string }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as { status: string; error?: string };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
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
  const id = (drafted as unknown as { result: { id: string } }).result.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

type Night = { date: string; available: boolean; source: string | null };
async function nights(id: string, from: number, to: number): Promise<string[]> {
  const response = await request('GET', `/listings/${id}/calendar?from=${day(from)}&to=${day(to)}`);
  expect(response.status).toBe(200);
  return ((await response.json()) as Night[]).map(
    n => `${n.date === day(from) ? 0 : '+'}${n.available ? 'free' : 'off'}:${n.source}`,
  );
}

type Imported = {
  url: string;
  lastAttemptAt: string | null;
  lastSyncAt: string | null;
  reason: 'unreachable' | 'notACalendar' | null;
};
async function imported(id: string, token: string): Promise<Imported[]> {
  const response = await request('GET', `/listings/${id}/imported-calendars`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Imported[];
}

/** Waits for the sweep to fetch every address after `since`: each was attempted since then. */
async function swept(id: string, token: string, since = new Date().toISOString()): Promise<Imported[]> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const list = await imported(id, token);
    if (list.every(each => each.lastAttemptAt !== null && each.lastAttemptAt > since)) return list;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('The sweep never ran');
}

describe('Calendar import', () => {
  it('links up to 10 http(s) addresses, read back in order, each time null until it happens', async () => {
    const host = await account('host-import-1@example.com', ['host']);
    const stranger = await account('stranger-import-1@example.com', ['traveller']);
    const id = await publishedListing(host);

    expect(await imported(id, host)).toEqual([]);
    const urls = ['https://b.invalid/one.ics', 'https://a.invalid/two.ics'];
    expect((await command('PUT', `/listings/${id}/imported-calendars`, { urls }, host)).status).toBe('SUCCESS');
    const list = await imported(id, host);
    expect(list.map(each => each.url)).toEqual(urls);
    expect(list.map(each => each.reason)).toEqual([null, null]);

    const tooMany = Array.from({ length: 11 }, (_, i) => `https://a.invalid/${i}.ics`);
    expect((await command('PUT', `/listings/${id}/imported-calendars`, { urls: tooMany }, host)).error).toBe(
      'TooManyOutsideCalendars',
    );
    expect(
      (await command('PUT', `/listings/${id}/imported-calendars`, { urls: ['ftp://a.invalid/x'] }, host)).error,
    ).toBe('InvalidOutsideCalendarUrl');
    // An address a person gives is fetched over https only (ADR 157).
    expect(
      (await command('PUT', `/listings/${id}/imported-calendars`, { urls: ['http://a.invalid/x.ics'] }, host)).error,
    ).toBe('InvalidOutsideCalendarUrl');
    expect((await command('PUT', `/listings/${id}/imported-calendars`, { urls }, stranger)).error).toBe(
      'NotTheListingHost',
    );
    expect((await request('PUT', `/listings/${id}/imported-calendars`, { urls: 'x' }, host)).status).toBe(400);
    expect((await request('PUT', `/listings/${id}/imported-calendars`, {}, host)).status).toBe(400);

    expect((await request('GET', `/listings/${id}/imported-calendars`)).status).toBe(401);
    expect((await request('GET', `/listings/${id}/imported-calendars`, undefined, stranger)).status).toBe(404);
  });

  it('blocks the nights of the events, follows them, keeps them when a fetch fails, and keeps the host’s blocks apart', async () => {
    const host = await account('host-import-2@example.com', ['host']);
    const id = await publishedListing(host);
    outside.set('/a.ics', { status: 200, body: calendarOf(['one', 10, 12], ['two', 20]) });
    outside.set('/b.ics', { status: 200, body: calendarOf(['three', 11, 13]) });

    const urls = [`${outsideUrl}/a.ics`, `${outsideUrl}/b.ics`];
    expect((await command('PUT', `/listings/${id}/imported-calendars`, { urls }, host)).status).toBe('SUCCESS');
    const first = await swept(id, host);
    expect(first).toHaveLength(2);
    expect(first.every(each => each.lastSyncAt !== null)).toBe(true);
    expect(first.map(each => each.reason)).toEqual([null, null]);
    expect(await nights(id, 9, 14)).toEqual(['0free:null', '+off:import', '+off:import', '+off:import', '+free:null']);
    expect((await nights(id, 20, 21))[0]).toBe('0off:import');

    // Not exported again: the listing's calendar file holds the host's blocks only.
    const link = (
      (await (await request('GET', `/listings/${id}/calendar-link`, undefined, host)).json()) as { url: string }
    ).url;
    const exported = await (await fetch(`${app.address}${link}`)).text();
    expect(exported).not.toContain(ical(10));

    // A fetch that fails changes nothing; the event that moved moves; the host's unblock frees only the host's blocks.
    outside.set('/a.ics', { status: 500, body: 'down' });
    outside.set('/b.ics', { status: 200, body: calendarOf(['three', 15, 16]) });
    expect((await command('POST', `/listings/${id}/unblock`, { from: day(9), to: day(16) }, host)).status).toBe(
      'SUCCESS',
    );
    expect((await command('POST', `/listings/${id}/block`, { from: day(15), to: day(16) }, host)).status).toBe(
      'SUCCESS',
    );
    const second = await swept(id, host);
    expect(second).toHaveLength(2);
    expect(second[0].lastSyncAt).toBe(first[0].lastSyncAt);
    expect(second[1].lastSyncAt).not.toBe(first[1].lastSyncAt);
    // Why the last fetch failed, beside the times: an error status is a calendar that did not answer (calendar-sync-health).
    expect(second.map(each => each.reason)).toEqual(['unreachable', null]);
    expect(await nights(id, 10, 16)).toEqual([
      '0off:import',
      '+off:import',
      '+free:null',
      '+free:null',
      '+free:null',
      '+off:import',
    ]);

    // An address removed frees at once the nights only its events blocked.
    expect(
      (await command('PUT', `/listings/${id}/imported-calendars`, { urls: [`${outsideUrl}/b.ics`] }, host)).status,
    ).toBe('SUCCESS');
    expect(await nights(id, 10, 12)).toEqual(['0free:null', '+free:null']);
    outside.set('/b.ics', { status: 200, body: 'not a calendar' });
    expect((await swept(id, host)).map(each => each.reason)).toEqual(['notACalendar']);
    expect((await nights(id, 15, 16))[0]).toBe('0off:import');

    // The host's own block stays when the event goes; a read clears the reason.
    outside.set('/b.ics', { status: 200, body: calendarOf() });
    expect((await swept(id, host)).map(each => each.reason)).toEqual([null]);
    expect(await nights(id, 15, 16)).toEqual(['0off:null']);
  });

  it('never fetches a private address, an IP literal of one, a redirect to one or more than 2 MB: each is a calendar that did not answer (ADR 157)', async () => {
    const host = await account('host-import-ssrf@example.com', ['host']);
    const id = await publishedListing(host);
    const port = new URL(localCalendars).port;
    outside.set('/moved.ics', { status: 302, body: '', location: 'https://169.254.169.254/latest/meta-data' });
    outside.set('/huge.ics', { status: 200, body: `BEGIN:VCALENDAR\r\n${'X'.repeat(2_200_000)}\r\nEND:VCALENDAR\r\n` });
    served.length = 0;

    const urls = [
      `https://127.0.0.1:${port}/loopback.ics`,
      `https://[::ffff:10.0.0.1]:${port}/mapped.ics`,
      `${outsideUrl}/moved.ics`,
      `${outsideUrl}/huge.ics`,
    ];
    expect((await command('PUT', `/listings/${id}/imported-calendars`, { urls }, host)).status).toBe('SUCCESS');
    const list = await swept(id, host);
    expect(list.map(each => each.reason)).toEqual(['unreachable', 'unreachable', 'unreachable', 'unreachable']);
    // The private addresses were never asked; the redirect was asked, and not where it pointed.
    // (The other listings of the suite are swept beside it: only this one's paths are looked for.)
    expect(served.filter(path => path === '/loopback.ics' || path === '/mapped.ics')).toEqual([]);
    expect(served).toContain('/moved.ics');
  });
});

type ChecklistStep = { key: string; current: { bookingMode?: string }; suggested?: { value: unknown; reason: string } };
async function bookingModeStep(id: string, token: string): Promise<ChecklistStep> {
  const response = await request('GET', `/listings/${id}/checklist`, undefined, token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { steps: ChecklistStep[] }).steps.find(step => step.key === 'rules')!;
}

describe('Booking → Listings', () => {
  it('advises bookings on request, never forces them, for the listing whose outside calendars Booking follows', async () => {
    const host = await account('host-import-advice@example.com', ['host']);
    const id = await publishedListing(host);
    expect((await bookingModeStep(id, host)).suggested).toBeUndefined();

    // Booking follows an outside calendar for the listing the listing request answered: Listings advises, by that id.
    outside.set('/advice.ics', { status: 200, body: calendarOf() });
    const urls = [`${outsideUrl}/advice.ics`];
    expect((await command('PUT', `/listings/${id}/imported-calendars`, { urls }, host)).status).toBe('SUCCESS');
    const advised = await bookingModeStep(id, host);
    expect(advised.current.bookingMode).toBe('instant');
    expect(advised.suggested).toEqual({ value: { bookingMode: 'request' }, reason: expect.any(String) });

    // The host keeps instant booking if they choose it: the listing stays published and bookable at once.
    expect(((await (await request('GET', `/listings/${id}`)).json()) as { status: string }).status).toBe('published');

    // On request, or following no calendar, there is nothing to advise.
    expect((await command('PUT', `/listings/${id}/booking-mode`, { mode: 'request' }, host)).status).toBe('SUCCESS');
    expect((await bookingModeStep(id, host)).suggested).toBeUndefined();
    expect((await command('PUT', `/listings/${id}/booking-mode`, { mode: 'instant' }, host)).status).toBe('SUCCESS');
    expect((await command('PUT', `/listings/${id}/imported-calendars`, { urls: [] }, host)).status).toBe('SUCCESS');
    expect((await bookingModeStep(id, host)).suggested).toBeUndefined();
  });
});
