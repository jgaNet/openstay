import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
const HOST_EMAIL = 'host@example.com';
const TRAVELLER_EMAIL = 'traveller@example.com';

interface Account {
  id: string;
  token: string;
}

interface Booking {
  id: string;
  status: string;
  contact?: { email: string };
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-contact-'));
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  rmSync(directory, { recursive: true, force: true });
});

const databasePath = () => join(directory, 'openstay.db');

async function start(): Promise<Application> {
  const app = await createApplication({ databasePath: databasePath() });
  await app.start(0);
  started.push(app);
  return app;
}

function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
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

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

const host = (app: Application) => account(app, HOST_EMAIL, ['host']);
const traveller = (app: Application) => account(app, TRAVELLER_EMAIL, ['traveller']);

/** A published listing of the host, in the booking mode given (`instant` until the host says otherwise). */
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

/** Books the stay from `from` to `to`, nights from now, and answers the booking's id. */
async function bookingOf(app: Application, guest: Account, listingId: string, from = 10, to = 13): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    guest.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const response = await send(app, 'POST', '/bookings', { quoteId }, guest.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function readBooking(app: Application, id: string, viewer: Account): Promise<Booking> {
  const response = await send(app, 'GET', `/bookings/${id}`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Booking;
}

/** Sends an action on a booking (`accept`, `decline` or `cancel`) as `actor`, and answers the response. */
function act(app: Application, id: string, action: 'accept' | 'decline' | 'cancel', actor: Account): Promise<Response> {
  return send(app, 'POST', `/bookings/${id}/${action}`, undefined, actor.token);
}

/** Moves a request's expiry to the past in the shared database, as time would. */
function expireInDatabase(id: string) {
  const database = new DatabaseSync(databasePath());
  database
    .prepare('UPDATE bookings SET expires_at = ? WHERE id = ?')
    .run(new Date(Date.now() - 3_600_000).toISOString(), id);
  database.close();
}

describe('the contact of a booking', () => {
  it('shows the traveller the host’s email, and the host the traveller’s, once a booking is confirmed at once', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));

    expect((await readBooking(app, id, guest)).contact).toEqual({ email: HOST_EMAIL });
    expect((await readBooking(app, id, owner)).contact).toEqual({ email: TRAVELLER_EMAIL });
  });

  it('shows no contact while a request waits for its host, to either party', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner, 'request'));

    expect((await readBooking(app, id, guest)).status).toBe('requested');
    expect(await readBooking(app, id, guest)).not.toHaveProperty('contact');
    expect(await readBooking(app, id, owner)).not.toHaveProperty('contact');
  });

  it('shows the contact once the host accepts the request, and the answer to the acceptance carries it', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner, 'request'));

    const accepted = (await (await act(app, id, 'accept', owner)).json()) as Booking;
    expect(accepted.contact).toEqual({ email: TRAVELLER_EMAIL });
    expect((await readBooking(app, id, guest)).contact).toEqual({ email: HOST_EMAIL });
    expect((await readBooking(app, id, owner)).contact).toEqual({ email: TRAVELLER_EMAIL });
  });

  it('shows no contact for a request the host declines, or that expires', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');
    const declined = await bookingOf(app, guest, listingId, 10, 13);
    const expired = await bookingOf(app, guest, listingId, 20, 23);

    expect((await act(app, declined, 'decline', owner)).status).toBe(200);
    expireInDatabase(expired);

    for (const id of [declined, expired]) {
      expect(await readBooking(app, id, guest)).not.toHaveProperty('contact');
      expect(await readBooking(app, id, owner)).not.toHaveProperty('contact');
    }
  });

  it('still shows the contact of a booking cancelled after it was confirmed, to both parties', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    expect((await act(app, id, 'cancel', guest)).status).toBe(200);

    expect((await readBooking(app, id, guest)).status).toBe('cancelled');
    expect((await readBooking(app, id, guest)).contact).toEqual({ email: HOST_EMAIL });
    expect((await readBooking(app, id, owner)).contact).toEqual({ email: TRAVELLER_EMAIL });
  });

  it('is shown only to the parties of the booking: a stranger gets no booking at all', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const stranger = await account(app, 'stranger@example.com', ['traveller']);
    const id = await bookingOf(app, guest, await published(app, owner));

    expect((await send(app, 'GET', `/bookings/${id}`, undefined, stranger.token)).status).toBe(404);
  });
});
