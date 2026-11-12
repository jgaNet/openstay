import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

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

interface Imported {
  url: string;
  lastAttemptAt: string | null;
  lastSyncAt: string | null;
}

interface Night {
  date: string;
  available: boolean;
  source: 'import' | null;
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

let databaseUrl: string;
const started: Application[] = [];
let outside: Server;
let outsideAddress: string;
const answers = new Map<string, Answer>();
const fetched: string[] = [];

beforeEach(async () => {
  databaseUrl = await testDatabase();
  answers.clear();
  fetched.length = 0;
  outside = createServer((request, response) => {
    fetched.push(`${request.method} ${request.url}`);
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
  outside.closeAllConnections();
  await new Promise(resolve => outside.close(resolve));
});

async function start(
  options: { clockOffsetDays?: number; jobsIntervalSeconds?: number; importTimeoutMs?: number } = {},
): Promise<Application> {
  const app = await createApplication({ databaseUrl, jobsIntervalSeconds: 1, ...options });
  await app.start(0);
  started.push(app);
  return app;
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

/** An iCalendar file of the events, its lines ending with `eol`. */
function calendarFile(events: OutsideEvent[], eol = '\r\n'): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Elsewhere//EN'];
  for (const event of events) {
    lines.push('BEGIN:VEVENT');
    if (event.uid !== undefined) lines.push(`UID:${event.uid}`);
    lines.push(`DTSTART;VALUE=DATE:${ical(daysFromToday(event.from))}`);
    if (event.to !== undefined) lines.push(`DTEND;VALUE=DATE:${ical(daysFromToday(event.to))}`);
    lines.push('SUMMARY:Reserved', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join(eol) + eol;
}

/** Serves the events at a path of the outside site, and answers its address. */
function serve(path: string, events: OutsideEvent[], eol = '\r\n'): string {
  answers.set(path, { status: 200, body: calendarFile(events, eol) });
  return `${outsideAddress}${path}`;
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

async function link(app: Application, owner: Account, listingId: string, urls: string[]): Promise<Imported[]> {
  const response = await send(app, 'PUT', `/listings/${listingId}/imported-calendars`, { urls }, owner.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Imported[];
}

async function linked(app: Application, reader: Account, listingId: string): Promise<Imported[]> {
  const response = await send(app, 'GET', `/listings/${listingId}/imported-calendars`, undefined, reader.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Imported[];
}

/**
 * Waits for a sweep that started after now to have fetched every linked address of the listing: what it fetched is what the
 * outside site answers now. `offsetDays` is the clock offset of the servers.
 */
async function synced(app: Application, owner: Account, listingId: string, offsetDays = 0): Promise<Imported[]> {
  const mark = new Date(Date.now() + offsetDays * DAY_MS).toISOString();
  const deadline = Date.now() + 15_000;
  for (;;) {
    const list = await linked(app, owner, listingId);
    if (list.every(entry => entry.lastAttemptAt !== null && entry.lastAttemptAt > mark)) {
      return list;
    }
    if (Date.now() > deadline) {
      throw new Error(`no sweep since ${mark}: ${JSON.stringify(list)}`);
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

async function calendar(app: Application, listingId: string, from: number, to: number): Promise<Night[]> {
  const query = new URLSearchParams({ from: daysFromToday(from), to: daysFromToday(to) });
  const response = await send(app, 'GET', `/listings/${listingId}/calendar?${query}`);
  expect(response.status).toBe(200);
  return (await response.json()) as Night[];
}

/** The sources of the nights from `from` up to `to`: `import`, `blocked` (unavailable, not imported), or `free`. */
async function states(app: Application, listingId: string, from: number, to: number): Promise<string[]> {
  return (await calendar(app, listingId, from, to)).map(night =>
    night.source === 'import' ? (night.available ? 'import but free?' : 'import') : night.available ? 'free' : 'taken',
  );
}

async function quote(app: Application, guest: Account, listingId: string, from: number, to: number) {
  return send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    guest.token,
  );
}

async function book(app: Application, guest: Account, listingId: string, from: number, to: number) {
  const quoted = await quote(app, guest, listingId, from, to);
  expect(quoted.status).toBe(201);
  const quoteId = ((await quoted.json()) as { id: string }).id;
  return send(app, 'POST', '/bookings', { quoteId }, guest.token);
}

async function hold(app: Application, guest: Account, listingId: string, from: number, to: number) {
  return send(
    app,
    'POST',
    '/holds',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    guest.token,
  );
}

async function nightsRange(
  app: Application,
  owner: Account,
  listingId: string,
  change: string,
  from: number,
  to: number,
) {
  return send(
    app,
    'POST',
    `/listings/${listingId}/${change}`,
    { from: daysFromToday(from), to: daysFromToday(to) },
    owner.token,
  );
}

describe('linking outside calendars', () => {
  it('keeps the addresses in the order given, each time null until it happens, and a new list replaces it', async () => {
    const app = await start({ jobsIntervalSeconds: 3600 });
    const owner = await host(app);
    const listingId = await published(app, owner);

    expect(await linked(app, owner, listingId)).toEqual([]);
    const first = ['https://b.example/cal.ics', 'http://a.example/x.ics', 'https://c.example/y'];
    const answered = await link(app, owner, listingId, first);
    expect(answered).toEqual(first.map(url => ({ url, lastAttemptAt: null, lastSyncAt: null })));
    expect(await linked(app, owner, listingId)).toEqual(answered);

    const second = ['https://c.example/y', 'https://d.example/z'];
    expect((await link(app, owner, listingId, second)).map(entry => entry.url)).toEqual(second);
    expect((await linked(app, owner, listingId)).map(entry => entry.url)).toEqual(second);

    expect(await link(app, owner, listingId, [])).toEqual([]);
  });

  it.each([
    ['eleven addresses', Array.from({ length: 11 }, (_, n) => `https://example.com/${n}.ics`)],
    ['an ftp address', ['ftp://example.com/cal.ics']],
    ['something that is not an address', ['not a url']],
    ['an address with no host', ['http://']],
    ['an address given twice', ['https://example.com/a', 'https://example.com/a']],
    ['a number', [42]],
    ['a list that is not one', 'https://example.com/a'],
  ])('refuses %s with 422, and keeps the list it had', async (_, urls) => {
    const app = await start({ jobsIntervalSeconds: 3600 });
    const owner = await host(app);
    const listingId = await published(app, owner);
    await link(app, owner, listingId, ['https://example.com/kept']);

    const response = await send(app, 'PUT', `/listings/${listingId}/imported-calendars`, { urls }, owner.token);
    expect(response.status).toBe(422);
    expect((await linked(app, owner, listingId)).map(entry => entry.url)).toEqual(['https://example.com/kept']);
  });

  it('takes ten addresses', async () => {
    const app = await start({ jobsIntervalSeconds: 3600 });
    const owner = await host(app);
    const listingId = await published(app, owner);
    const urls = Array.from({ length: 10 }, (_, n) => `https://example.com/${n}.ics`);
    expect(await link(app, owner, listingId, urls)).toHaveLength(10);
  });

  it('is given by the host or a manager, read by them and the viewers, and by no one else', async () => {
    const app = await start({ jobsIntervalSeconds: 3600 });
    const owner = await host(app);
    const manager = await account(app, 'manager@example.com', ['host']);
    const viewer = await account(app, 'viewer@example.com', ['host']);
    const stranger = await account(app, 'stranger@example.com', ['host']);
    const listingId = await published(app, owner);
    const created = await send(app, 'POST', '/organisations', { name: 'Lisbon stays' }, owner.token);
    const orgId = ((await created.json()) as { id: string }).id;
    for (const [email, role] of [
      ['manager@example.com', 'manager'],
      ['viewer@example.com', 'viewer'],
    ]) {
      const added = await send(app, 'POST', `/organisations/${orgId}/members`, { email, role }, owner.token);
      expect(added.status).toBe(201);
    }
    const moved = await send(
      app,
      'POST',
      `/listings/${listingId}/move-to-organisation`,
      { organisationId: orgId },
      owner.token,
    );
    expect(moved.status).toBe(200);

    await link(app, manager, listingId, ['https://example.com/by-manager']);
    for (const reader of [owner, manager, viewer]) {
      expect((await linked(app, reader, listingId)).map(entry => entry.url)).toEqual([
        'https://example.com/by-manager',
      ]);
    }
    const body = { urls: ['https://example.com/other'] };
    expect((await send(app, 'PUT', `/listings/${listingId}/imported-calendars`, body, viewer.token)).status).toBe(403);
    expect((await send(app, 'PUT', `/listings/${listingId}/imported-calendars`, body, stranger.token)).status).toBe(
      403,
    );
    expect(
      (await send(app, 'GET', `/listings/${listingId}/imported-calendars`, undefined, stranger.token)).status,
    ).toBe(403);
    expect((await send(app, 'GET', `/listings/${listingId}/imported-calendars`)).status).toBe(401);
    expect((await send(app, 'GET', '/listings/nope/imported-calendars', undefined, owner.token)).status).toBe(404);
  });
});

describe('the sweep', () => {
  it('fetches each address with a GET, and blocks the nights of its events from today on', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const url = serve('/a.ics', [{ uid: 'one@else', from: 5, to: 8 }]);
    await link(app, owner, listingId, [url]);

    const [entry] = await synced(app, owner, listingId);
    expect(entry.lastSyncAt).toBe(entry.lastAttemptAt);
    expect(fetched).toContain('GET /a.ics');

    expect(await calendar(app, listingId, 4, 9)).toEqual([
      { date: daysFromToday(4), available: true, source: null },
      { date: daysFromToday(5), available: false, source: 'import' },
      { date: daysFromToday(6), available: false, source: 'import' },
      { date: daysFromToday(7), available: false, source: 'import' },
      { date: daysFromToday(8), available: true, source: null },
    ]);
  });

  it('takes nights that cannot be quoted, booked or held, and a search for them does not find the listing', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await link(app, owner, listingId, [serve('/a.ics', [{ uid: 'one', from: 10, to: 12 }])]);
    await synced(app, owner, listingId);

    expect((await quote(app, guest, listingId, 11, 14)).status).toBe(409);
    expect((await hold(app, guest, listingId, 9, 11)).status).toBe(409);
    const search = async (from: number, to: number) => {
      const query = new URLSearchParams({ city: 'Lisbon', checkIn: daysFromToday(from), checkOut: daysFromToday(to) });
      const response = await send(app, 'GET', `/listings?${query}`);
      expect(response.status).toBe(200);
      return ((await response.json()) as { id: string }[]).map(listing => listing.id);
    };
    expect(await search(10, 11)).not.toContain(listingId);
    expect(await search(12, 14)).toContain(listingId);
    expect((await book(app, guest, listingId, 12, 14)).status).toBe(201);
  });

  it('reads LF lines, takes an event without DTEND as one night, and ignores the events it cannot read', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const body = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'UID:one-night',
      `DTSTART;VALUE=DATE:${ical(daysFromToday(3))}`,
      'END:VEVENT',
      'BEGIN:VEVENT',
      `DTSTART;VALUE=DATE:${ical(daysFromToday(5))}`,
      `DTEND;VALUE=DATE:${ical(daysFromToday(6))}`,
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:timed',
      `DTSTART:${ical(daysFromToday(6))}T150000Z`,
      `DTEND:${ical(daysFromToday(7))}T100000Z`,
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:backwards',
      `DTSTART;VALUE=DATE:${ical(daysFromToday(8))}`,
      `DTEND;VALUE=DATE:${ical(daysFromToday(8))}`,
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ].join('\n');
    answers.set('/lf.ics', { status: 200, body });
    await link(app, owner, listingId, [`${outsideAddress}/lf.ics`]);
    const [entry] = await synced(app, owner, listingId);
    expect(entry.lastSyncAt).not.toBeNull();

    expect(await states(app, listingId, 2, 9)).toEqual(['free', 'import', 'free', 'free', 'free', 'free', 'free']);
  });

  it('blocks no night before today', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    await link(app, owner, listingId, [serve('/a.ics', [{ uid: 'one', from: -3, to: 2 }])]);
    await synced(app, owner, listingId);

    expect(await states(app, listingId, -3, 3)).toEqual(['free', 'free', 'free', 'import', 'import', 'free']);
  });

  it('reads today from the clock moved by CLOCK_OFFSET_DAYS', async () => {
    const app = await start({ clockOffsetDays: 3 });
    const owner = await host(app);
    const listingId = await published(app, owner);
    await link(app, owner, listingId, [serve('/a.ics', [{ uid: 'one', from: 1, to: 6 }])]);
    await synced(app, owner, listingId, 3);

    // Today is three days on: the nights 1 and 2 are past.
    expect(await states(app, listingId, 1, 7)).toEqual(['free', 'free', 'import', 'import', 'import', 'free']);
  });
});

describe('following the outside calendar', () => {
  it('moves the nights of an event whose dates moved, and frees those of an event that disappeared', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const url = serve('/a.ics', [
      { uid: 'moves', from: 2, to: 4 },
      { uid: 'goes', from: 6, to: 7 },
    ]);
    await link(app, owner, listingId, [url]);
    await synced(app, owner, listingId);
    expect(await states(app, listingId, 2, 8)).toEqual(['import', 'import', 'free', 'free', 'import', 'free']);

    serve('/a.ics', [{ uid: 'moves', from: 3, to: 6 }]);
    await synced(app, owner, listingId);
    expect(await states(app, listingId, 2, 8)).toEqual(['free', 'import', 'import', 'import', 'free', 'free']);
  });

  it('keeps a night another event, of the same calendar or another, still blocks', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const first = serve('/a.ics', [
      { uid: 'a1', from: 2, to: 4 },
      { uid: 'a2', from: 3, to: 5 },
    ]);
    const second = serve('/b.ics', [{ uid: 'b1', from: 4, to: 6 }]);
    await link(app, owner, listingId, [first, second]);
    await synced(app, owner, listingId);
    expect(await states(app, listingId, 2, 7)).toEqual(['import', 'import', 'import', 'import', 'free']);

    serve('/a.ics', [{ uid: 'a2', from: 3, to: 5 }]);
    serve('/b.ics', []);
    await synced(app, owner, listingId);
    expect(await states(app, listingId, 2, 7)).toEqual(['free', 'import', 'import', 'free', 'free']);
  });

  it('frees at once, when an address is removed from the list, the nights only its events blocked', async () => {
    const app = await start({ jobsIntervalSeconds: 1 });
    const owner = await host(app);
    const listingId = await published(app, owner);
    const first = serve('/a.ics', [{ uid: 'a', from: 2, to: 4 }]);
    const second = serve('/b.ics', [{ uid: 'b', from: 3, to: 5 }]);
    await link(app, owner, listingId, [first, second]);
    await synced(app, owner, listingId);

    const kept = await link(app, owner, listingId, [second]);
    expect(kept[0].lastSyncAt).not.toBeNull();
    // Even with the outside site gone, the removed address frees its nights, and the kept one keeps its own.
    answers.clear();
    expect(await states(app, listingId, 2, 6)).toEqual(['free', 'import', 'import', 'free']);
  });

  it('changes nothing when a fetch fails, and follows the calendar again once it answers', async () => {
    const app = await start({ importTimeoutMs: 300 });
    const owner = await host(app);
    const listingId = await published(app, owner);
    await link(app, owner, listingId, [serve('/a.ics', [{ uid: 'a', from: 2, to: 4 }])]);
    const [good] = await synced(app, owner, listingId);

    const failures: Answer[] = [
      { status: 500, body: 'broken' },
      { status: 404, body: 'gone' },
      { status: 200, body: '<html>maintenance</html>' },
      { status: 200, body: calendarFile([{ uid: 'late', from: 6, to: 7 }]), delayMs: 1500 },
    ];
    for (const failure of failures) {
      answers.set('/a.ics', failure);
      const [after] = await synced(app, owner, listingId);
      expect(after.lastAttemptAt! > good.lastAttemptAt!).toBe(true);
      expect(after.lastSyncAt).toBe(good.lastSyncAt);
      expect(await states(app, listingId, 2, 7)).toEqual(['import', 'import', 'free', 'free', 'free']);
    }

    serve('/a.ics', [{ uid: 'a', from: 5, to: 6 }]);
    const [recovered] = await synced(app, owner, listingId);
    expect(recovered.lastSyncAt).toBe(recovered.lastAttemptAt);
    expect(await states(app, listingId, 2, 7)).toEqual(['free', 'free', 'free', 'import', 'free']);
  });

  it('gives the outcome of a single server with two servers sweeping', async () => {
    const first = await start();
    const second = await start();
    const owner = await host(first);
    const listingId = await published(first, owner);
    await link(first, owner, listingId, [serve('/a.ics', [{ uid: 'a', from: 2, to: 4 }])]);
    await synced(second, owner, listingId);
    serve('/a.ics', [{ uid: 'a', from: 3, to: 5 }]);
    await synced(first, owner, listingId);
    await synced(second, owner, listingId);

    for (const app of [first, second]) {
      expect(await states(app, listingId, 2, 6)).toEqual(['free', 'import', 'import', 'free']);
    }
  });
});

describe('imported nights and the others', () => {
  it('takes nothing from a booking or a hold, and blocks their nights once they are given back', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const holder = await traveller(app, 'holder@example.com');
    const listingId = await published(app, owner);
    const booked = await book(app, guest, listingId, 2, 4);
    expect(booked.status).toBe(201);
    const bookingId = ((await booked.json()) as { id: string }).id;
    expect((await hold(app, holder, listingId, 6, 8)).status).toBe(201);

    await link(app, owner, listingId, [serve('/a.ics', [{ uid: 'a', from: 1, to: 9 }])]);
    await synced(app, owner, listingId);
    expect(await states(app, listingId, 1, 9)).toEqual([
      'import',
      'taken',
      'taken',
      'import',
      'import',
      'taken',
      'taken',
      'import',
    ]);

    // The holder still books the nights of the hold.
    expect((await book(app, holder, listingId, 6, 8)).status).toBe(201);

    // A cancelled booking gives its nights back at once; the event blocks them at the next sweep (request 97). The cancellation
    // starts a sweep, whose fetch takes a while, so the read that follows is not overtaken by it.
    answers.get('/a.ics')!.delayMs = 1_500;
    expect((await send(app, 'POST', `/bookings/${bookingId}/cancel`, undefined, guest.token)).status).toBe(200);
    expect(await states(app, listingId, 1, 5)).toEqual(['import', 'free', 'free', 'import']);
    // Two sweeps: the second starts once the first, which stores the nights the booking left, has finished.
    await synced(app, owner, listingId);
    await synced(app, owner, listingId);
    expect(await states(app, listingId, 1, 5)).toEqual(['import', 'import', 'import', 'import']);
  });

  it('keeps the host’s own blocks apart: the host’s unblock frees none of the event’s nights, and an event frees none of the host’s', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    expect((await nightsRange(app, owner, listingId, 'block', 2, 4)).status).toBe(200);
    await link(app, owner, listingId, [serve('/a.ics', [{ uid: 'a', from: 3, to: 6 }])]);
    await synced(app, owner, listingId);
    expect(await states(app, listingId, 2, 7)).toEqual(['taken', 'import', 'import', 'import', 'free']);

    // The host may still block a night the event blocks, and unblocking frees only the host's own.
    expect((await nightsRange(app, owner, listingId, 'block', 5, 6)).status).toBe(200);
    expect((await nightsRange(app, owner, listingId, 'unblock', 3, 6)).status).toBe(200);
    expect(await states(app, listingId, 2, 7)).toEqual(['taken', 'import', 'import', 'import', 'free']);

    expect((await nightsRange(app, owner, listingId, 'block', 4, 5)).status).toBe(200);
    serve('/a.ics', []);
    await synced(app, owner, listingId);
    expect(await states(app, listingId, 2, 7)).toEqual(['taken', 'free', 'taken', 'free', 'free']);
  });

  it('leaves the imported nights out of the calendar export', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    expect((await nightsRange(app, owner, listingId, 'block', 10, 11)).status).toBe(200);
    await link(app, owner, listingId, [serve('/a.ics', [{ uid: 'a@else', from: 2, to: 4 }])]);
    await synced(app, owner, listingId);

    const linkResponse = await send(app, 'GET', `/listings/${listingId}/calendar-link`, undefined, owner.token);
    const { url } = (await linkResponse.json()) as { url: string };
    const file = await (await fetch(`${app.address}${url}`)).text();
    expect(file).not.toContain('a@else');
    expect(file).not.toContain(ical(daysFromToday(2)));
    expect(file).toContain(`DTSTART;VALUE=DATE:${ical(daysFromToday(10))}`);
    expect(file.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  });
});
