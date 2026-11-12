import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';
import { Service, serviceAnswering } from '../testing/notification-service';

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

/** What the outside site answers at a path: a status, a body, and how long it waits before answering. */
interface Answer {
  status: number;
  body: string;
  delayMs?: number;
}

/** An event of an outside calendar, its nights counted from today. */
interface OutsideEvent {
  uid?: string;
  from: number;
  to?: number;
}

/** A conflict as the route answers it. */
interface Conflict {
  bookingId: string;
  url: string;
  uid: string;
  from: string;
  to: string;
}

let databaseUrl: string;
const started: Application[] = [];
const services: Service[] = [];
let outside: Server;
let outsideAddress: string;
const answers = new Map<string, Answer>();

beforeEach(async () => {
  databaseUrl = await testDatabase();
  answers.clear();
  outside = createServer((request, response) => {
    const answer = answers.get(request.url ?? '') ?? { status: 404, body: 'not found' };
    setTimeout(() => {
      response.writeHead(answer.status, { 'content-type': 'text/calendar' });
      response.end(answer.body);
    }, answer.delayMs ?? 0);
  });
  await new Promise<void>(resolve => outside.listen(0, '127.0.0.1', resolve));
  outsideAddress = `http://127.0.0.1:${(outside.address() as AddressInfo).port}`;
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  for (const service of services.splice(0)) {
    await service.close();
  }
  outside.closeAllConnections();
  await new Promise(resolve => outside.close(resolve));
});

async function start(options: { notifyUrl?: string } = {}): Promise<Application> {
  const app = await createApplication({ databaseUrl, jobsIntervalSeconds: 1, ...options });
  await app.start(0);
  started.push(app);
  return app;
}

async function notificationService(
  answer: (received: number, body: Record<string, string>) => 'accept' | 'refuse' | 'silent',
): Promise<Service> {
  const service = await serviceAnswering(answer);
  services.push(service);
  return service;
}

async function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = {};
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

const ical = (date: string) => date.replace(/-/g, '');

/** An iCalendar file of the events, its lines ending with CRLF. */
function calendarFile(events: OutsideEvent[]): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Elsewhere//EN'];
  for (const event of events) {
    lines.push('BEGIN:VEVENT');
    if (event.uid !== undefined) lines.push(`UID:${event.uid}`);
    lines.push(`DTSTART;VALUE=DATE:${ical(daysFromToday(event.from))}`);
    if (event.to !== undefined) lines.push(`DTEND;VALUE=DATE:${ical(daysFromToday(event.to))}`);
    lines.push('SUMMARY:Reserved', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

/** Serves the events at a path of the outside site, and answers its address. */
function serve(path: string, events: OutsideEvent[]): string {
  answers.set(path, { status: 200, body: calendarFile(events) });
  return `${outsideAddress}${path}`;
}

/** Makes the outside site answer a path only after `delayMs`, so a sweep is still fetching when a read follows it. */
function slowly(path: string, delayMs: number): void {
  const answer = answers.get(path);
  if (answer === undefined) throw new Error(`nothing served at ${path}`);
  answer.delayMs = delayMs;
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
const traveller = (app: Application, email = 'traveller@example.com') => account(app, email, ['traveller']);

async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

async function link(app: Application, owner: Account, listingId: string, urls: string[]): Promise<void> {
  const response = await send(app, 'PUT', `/listings/${listingId}/imported-calendars`, { urls }, owner.token);
  expect(response.status).toBe(200);
}

/** Waits for a sweep that started after now to have fetched every linked address of the listing. */
async function synced(app: Application, owner: Account, listingId: string): Promise<void> {
  const mark = new Date().toISOString();
  const deadline = Date.now() + 15_000;
  for (;;) {
    const response = await send(app, 'GET', `/listings/${listingId}/imported-calendars`, undefined, owner.token);
    const list = (await response.json()) as { lastAttemptAt: string | null }[];
    if (list.every(entry => entry.lastAttemptAt !== null && entry.lastAttemptAt > mark)) {
      return;
    }
    if (Date.now() > deadline) {
      throw new Error(`no sweep since ${mark}`);
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

/**
 * Waits until a sweep that started after now has finished its work, conflicts included. A sweep fetches first and records the
 * conflicts after, and sweeps never overlap: once a second sweep has fetched, the one before it has finished.
 */
async function swept(app: Application, owner: Account, listingId: string): Promise<void> {
  await synced(app, owner, listingId);
  await synced(app, owner, listingId);
}

/** Waits until `read` gives `expected`, for what a sweep or a notice does in the background; fails after 15 seconds. */
async function until(read: () => unknown, expected: unknown): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (JSON.stringify(read()) !== JSON.stringify(expected) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  expect(read()).toEqual(expected);
}

async function conflictsOf(app: Application, reader: Account, listingId: string): Promise<Conflict[]> {
  const response = await send(app, 'GET', `/listings/${listingId}/calendar-conflicts`, undefined, reader.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Conflict[];
}

/** The sources of the nights from `from` up to `to`: `import`, `taken` (booked or held), or `free`. */
async function states(app: Application, listingId: string, from: number, to: number): Promise<string[]> {
  const query = new URLSearchParams({ from: daysFromToday(from), to: daysFromToday(to) });
  const response = await send(app, 'GET', `/listings/${listingId}/calendar?${query}`);
  expect(response.status).toBe(200);
  const nights = (await response.json()) as { available: boolean; source: 'import' | null }[];
  return nights.map(night => (night.source === 'import' ? 'import' : night.available ? 'free' : 'taken'));
}

async function book(app: Application, guest: Account, listingId: string, from: number, to: number) {
  const quoted = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    guest.token,
  );
  expect(quoted.status).toBe(201);
  const quoteId = ((await quoted.json()) as { id: string }).id;
  return send(app, 'POST', '/bookings', { quoteId }, guest.token);
}

/** Books the stay, and answers its id. */
async function bookedId(app: Application, guest: Account, listingId: string, from: number, to: number) {
  const booked = await book(app, guest, listingId, from, to);
  expect(booked.status).toBe(201);
  return ((await booked.json()) as { id: string }).id;
}

/** The notices of one kind the service received, in the order they arrived. */
function arrivalsOf(service: Service, kind: string) {
  return service.arrivals.filter(arrival => arrival.body.kind === kind);
}

describe('the conflicts of imported calendars', () => {
  it('lists an event that shares a night with a confirmed booking, and blocks only the nights it does not share', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const bookingId = await bookedId(app, guest, listingId, 2, 4);

    await link(app, owner, listingId, [serve('/a.ics', [{ uid: 'a', from: 1, to: 9 }])]);
    await swept(app, owner, listingId);

    expect(await conflictsOf(app, owner, listingId)).toEqual([
      { bookingId, url: `${outsideAddress}/a.ics`, uid: 'a', from: daysFromToday(1), to: daysFromToday(9) },
    ]);
    expect(await states(app, listingId, 1, 9)).toEqual([
      'import',
      'taken',
      'taken',
      'import',
      'import',
      'import',
      'import',
      'import',
    ]);
  });

  it('is read by the host and the members of its organisation, and by nobody else', async () => {
    const app = await start();
    const owner = await host(app);
    const manager = await account(app, 'manager@example.com', ['host']);
    const viewer = await account(app, 'viewer@example.com', ['host']);
    const stranger = await account(app, 'stranger@example.com', ['host']);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const created = await send(app, 'POST', '/organisations', { name: 'Lisbon stays' }, owner.token);
    const orgId = ((await created.json()) as { id: string }).id;
    for (const [email, role] of [
      ['manager@example.com', 'manager'],
      ['viewer@example.com', 'viewer'],
    ]) {
      expect((await send(app, 'POST', `/organisations/${orgId}/members`, { email, role }, owner.token)).status).toBe(
        201,
      );
    }
    expect(
      (await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId: orgId }, owner.token))
        .status,
    ).toBe(200);
    const bookingId = await bookedId(app, guest, listingId, 2, 4);
    await link(app, owner, listingId, [serve('/a.ics', [{ uid: 'a', from: 1, to: 9 }])]);
    await swept(app, owner, listingId);

    const listed = [
      { bookingId, url: `${outsideAddress}/a.ics`, uid: 'a', from: daysFromToday(1), to: daysFromToday(9) },
    ];
    for (const reader of [owner, manager, viewer]) {
      expect(await conflictsOf(app, reader, listingId)).toEqual(listed);
    }
    expect(
      (await send(app, 'GET', `/listings/${listingId}/calendar-conflicts`, undefined, stranger.token)).status,
    ).toBe(404);
    expect((await send(app, 'GET', `/listings/${listingId}/calendar-conflicts`, undefined, guest.token)).status).toBe(
      404,
    );
    expect((await send(app, 'GET', `/listings/${listingId}/calendar-conflicts`)).status).toBe(401);
    expect((await send(app, 'GET', '/listings/nope/calendar-conflicts', undefined, owner.token)).status).toBe(404);
  });

  it('lists a request waiting for the host as no conflict, and lists it from the sweep after it is accepted', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, owner.token)).status,
    ).toBe(200);
    const requested = await book(app, guest, listingId, 2, 4);
    expect(requested.status).toBe(201);
    const bookingId = ((await requested.json()) as { id: string }).id;

    await link(app, owner, listingId, [serve('/a.ics', [{ uid: 'a', from: 1, to: 9 }])]);
    await swept(app, owner, listingId);
    expect(await conflictsOf(app, owner, listingId)).toEqual([]);
    // The request keeps its nights as a booking does.
    expect(await states(app, listingId, 1, 5)).toEqual(['import', 'taken', 'taken', 'import']);

    expect((await send(app, 'POST', `/bookings/${bookingId}/accept`, undefined, owner.token)).status).toBe(200);
    await swept(app, owner, listingId);
    expect(await conflictsOf(app, owner, listingId)).toEqual([
      { bookingId, url: `${outsideAddress}/a.ics`, uid: 'a', from: daysFromToday(1), to: daysFromToday(9) },
    ]);
  });

  it('ends a conflict at once when its booking leaves, and blocks the nights it frees at the next sweep', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const bookingId = await bookedId(app, guest, listingId, 2, 4);
    // The fetch takes a while, so a read right after the cancellation is not overtaken by the sweep it starts.
    const url = serve('/a.ics', [{ uid: 'a', from: 1, to: 9 }]);
    slowly('/a.ics', 1_500);
    await link(app, owner, listingId, [url]);
    await swept(app, owner, listingId);
    expect(await conflictsOf(app, owner, listingId)).toHaveLength(1);

    expect((await send(app, 'POST', `/bookings/${bookingId}/cancel`, undefined, guest.token)).status).toBe(200);
    expect(await conflictsOf(app, owner, listingId)).toEqual([]);
    expect(await states(app, listingId, 1, 5)).toEqual(['import', 'free', 'free', 'import']);

    await swept(app, owner, listingId);
    expect(await states(app, listingId, 1, 5)).toEqual(['import', 'import', 'import', 'import']);
  });

  it('ends a conflict at once when the booking changes its dates off the event, and lists it again when the event comes over it', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const bookingId = await bookedId(app, guest, listingId, 2, 4);
    await link(app, owner, listingId, [serve('/a.ics', [{ uid: 'a', from: 1, to: 9 }])]);
    await swept(app, owner, listingId);
    expect(await conflictsOf(app, owner, listingId)).toHaveLength(1);

    const moved = await send(
      app,
      'POST',
      `/bookings/${bookingId}/change-dates`,
      { checkIn: daysFromToday(10), checkOut: daysFromToday(12) },
      guest.token,
    );
    expect(moved.status).toBe(200);
    expect(await conflictsOf(app, owner, listingId)).toEqual([]);
    await swept(app, owner, listingId);
    expect(await states(app, listingId, 1, 12)).toEqual([
      'import',
      'import',
      'import',
      'import',
      'import',
      'import',
      'import',
      'import',
      'free',
      'taken',
      'taken',
    ]);

    serve('/a.ics', [{ uid: 'a', from: 9, to: 12 }]);
    await swept(app, owner, listingId);
    expect(await conflictsOf(app, owner, listingId)).toEqual([
      { bookingId, url: `${outsideAddress}/a.ics`, uid: 'a', from: daysFromToday(9), to: daysFromToday(12) },
    ]);
  });

  it('lists the conflicts in the order of the booking’s check-in, then UID', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const early = await bookedId(app, guest, listingId, 2, 4);
    const late = await bookedId(app, guest, listingId, 5, 7);
    await link(app, owner, listingId, [
      serve('/a.ics', [
        { uid: 'z', from: 5, to: 7 },
        { uid: 'b', from: 2, to: 4 },
        { uid: 'a', from: 2, to: 4 },
      ]),
    ]);
    await swept(app, owner, listingId);

    const url = `${outsideAddress}/a.ics`;
    expect(await conflictsOf(app, owner, listingId)).toEqual([
      { bookingId: early, url, uid: 'a', from: daysFromToday(2), to: daysFromToday(4) },
      { bookingId: early, url, uid: 'b', from: daysFromToday(2), to: daysFromToday(4) },
      { bookingId: late, url, uid: 'z', from: daysFromToday(5), to: daysFromToday(7) },
    ]);
  });

  it('ends a conflict at once when its calendar is unlinked', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await bookedId(app, guest, listingId, 2, 4);
    await link(app, owner, listingId, [serve('/a.ics', [{ uid: 'a', from: 1, to: 9 }])]);
    await swept(app, owner, listingId);
    expect(await conflictsOf(app, owner, listingId)).toHaveLength(1);

    await link(app, owner, listingId, []);
    expect(await conflictsOf(app, owner, listingId)).toEqual([]);
    expect(await states(app, listingId, 1, 5)).toEqual(['free', 'taken', 'taken', 'free']);
  });

  it('is listed without a notification service, and sends nothing', async () => {
    const service = await notificationService(() => 'accept');
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await bookedId(app, guest, listingId, 2, 4);
    await link(app, owner, listingId, [serve('/a.ics', [{ uid: 'a', from: 1, to: 9 }])]);
    await swept(app, owner, listingId);

    expect(await conflictsOf(app, owner, listingId)).toHaveLength(1);
    expect(service.arrivals).toEqual([]);
  });

  it('sends the host one notice per booking it conflicts with, however many sweeps and servers run', async () => {
    const service = await notificationService(() => 'accept');
    const app = await start({ notifyUrl: service.url });
    await start({ notifyUrl: service.url });
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const first = await bookedId(app, guest, listingId, 2, 4);
    const other = await bookedId(app, guest, listingId, 6, 8);
    await link(app, owner, listingId, [serve('/a.ics', [{ uid: 'a', from: 1, to: 9 }])]);
    await swept(app, owner, listingId);
    await swept(app, owner, listingId);
    expect(await conflictsOf(app, owner, listingId)).toHaveLength(2);

    await until(() => arrivalsOf(service, 'calendar-conflict').length, 2);
    const url = `${outsideAddress}/a.ics`;
    const sent = arrivalsOf(service, 'calendar-conflict');
    expect(sent.map(arrival => arrival.answered)).toEqual(['accepted', 'accepted']);
    for (const bookingId of [first, other]) {
      const notice = sent.find(arrival => arrival.body.bookingId === bookingId);
      expect(notice?.body).toEqual({
        id: expect.any(String),
        kind: 'calendar-conflict',
        hostId: owner.id,
        bookingId,
        listingId,
        url,
        uid: 'a',
        from: daysFromToday(1),
        to: daysFromToday(9),
        lang: 'en',
      });
    }
    // Later sweeps, on either server, send nothing more.
    await swept(app, owner, listingId);
    expect(arrivalsOf(service, 'calendar-conflict')).toHaveLength(2);
  });

  it('sends a notice the service refused again, with the same body, until it is accepted', async () => {
    let refusals = 0;
    const service = await notificationService((_, body) =>
      body.kind === 'calendar-conflict' && refusals++ < 2 ? 'refuse' : 'accept',
    );
    const app = await start({ notifyUrl: service.url });
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await bookedId(app, guest, listingId, 2, 4);
    await link(app, owner, listingId, [serve('/a.ics', [{ uid: 'a', from: 1, to: 9 }])]);
    await swept(app, owner, listingId);

    await until(
      () => arrivalsOf(service, 'calendar-conflict').map(arrival => arrival.answered),
      ['refused', 'refused', 'accepted'],
    );
    const sent = arrivalsOf(service, 'calendar-conflict');
    expect(new Set(sent.map(arrival => JSON.stringify(arrival.body))).size).toBe(1);
    await swept(app, owner, listingId);
    expect(arrivalsOf(service, 'calendar-conflict')).toHaveLength(3);
  });

  it('keeps a notice no service has accepted through a restart, and sends it once', async () => {
    let silent = true;
    const service = await notificationService((_, body) =>
      silent && body.kind === 'calendar-conflict' ? 'silent' : 'accept',
    );
    const first = await start({ notifyUrl: service.url });
    const owner = await host(first);
    const guest = await traveller(first);
    const listingId = await published(first, owner);
    await bookedId(first, guest, listingId, 2, 4);
    await link(first, owner, listingId, [serve('/a.ics', [{ uid: 'a', from: 1, to: 9 }])]);
    await swept(first, owner, listingId);
    await until(() => arrivalsOf(service, 'calendar-conflict').length > 0, true);

    await first.stop();
    started.splice(started.indexOf(first), 1);
    silent = false;
    const restarted = await start({ notifyUrl: service.url });
    await until(() => arrivalsOf(service, 'calendar-conflict').some(arrival => arrival.answered === 'accepted'), true);
    const ids = new Set(arrivalsOf(service, 'calendar-conflict').map(arrival => arrival.body.id));
    expect(ids.size).toBe(1);
    await swept(restarted, owner, listingId);
    expect(arrivalsOf(service, 'calendar-conflict').filter(arrival => arrival.answered === 'accepted')).toHaveLength(1);
  });

  it('is listed again, with no second notice, when its event moves over the booking or leaves it and comes back', async () => {
    const service = await notificationService(() => 'accept');
    const app = await start({ notifyUrl: service.url });
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const bookingId = await bookedId(app, guest, listingId, 2, 4);
    await link(app, owner, listingId, [serve('/a.ics', [{ uid: 'a', from: 1, to: 9 }])]);
    await swept(app, owner, listingId);
    await until(() => arrivalsOf(service, 'calendar-conflict').length, 1);

    // Moved, still over the booking: the listing shows its new nights, and nothing is sent again.
    serve('/a.ics', [{ uid: 'a', from: 1, to: 4 }]);
    await swept(app, owner, listingId);
    expect(await conflictsOf(app, owner, listingId)).toEqual([
      { bookingId, url: `${outsideAddress}/a.ics`, uid: 'a', from: daysFromToday(1), to: daysFromToday(4) },
    ]);

    // Moved off the booking: no conflict.
    serve('/a.ics', [{ uid: 'a', from: 6, to: 8 }]);
    await swept(app, owner, listingId);
    expect(await conflictsOf(app, owner, listingId)).toEqual([]);

    // Back over the booking: listed again, still one notice.
    serve('/a.ics', [{ uid: 'a', from: 1, to: 9 }]);
    await swept(app, owner, listingId);
    expect(await conflictsOf(app, owner, listingId)).toHaveLength(1);
    await swept(app, owner, listingId);
    expect(arrivalsOf(service, 'calendar-conflict')).toHaveLength(1);
  });
});
