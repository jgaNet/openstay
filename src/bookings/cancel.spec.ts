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
/** Three nights, two guests, at 12000 a night, a cleaning fee of 2500 and a tax of 300 per guest and night: 40300. */
const TAX_PER_GUEST_NIGHT = 300;
const TOTAL = 40_300;
const TAX = 2 * 3 * TAX_PER_GUEST_NIGHT;

interface Account {
  id: string;
  token: string;
}

interface Booking {
  id: string;
  status: string;
  total: number;
  cancellationPolicy: string;
  expiresAt?: string;
  cancellation?: { by: string; at: string; refundable: number };
  refund?: { amount: number; status: string };
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-cancel-'));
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

function send(
  app: Application,
  method: string,
  path: string,
  body?: unknown,
  token?: string,
  extraHeaders: Record<string, string> = {},
) {
  const headers: Record<string, string> = { ...extraHeaders };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return fetch(`${app.address}/${app.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** The date `days` after today, as `YYYY-MM-DD` in UTC. Negative counts go back. */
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

const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);
const traveller = (app: Application, email = 'traveller@example.com') => account(app, email, ['traveller']);

/** A published listing of the host, in the booking mode given (`instant` until the host says otherwise), taxed at 300. */
async function published(app: Application, owner: Account, mode: 'instant' | 'request' = 'instant'): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  expect(
    (await send(app, 'PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: TAX_PER_GUEST_NIGHT }, owner.token))
      .status,
  ).toBe(200);
  if (mode !== 'instant') {
    expect((await send(app, 'PUT', `/listings/${id}/booking-mode`, { mode }, owner.token)).status).toBe(200);
  }
  return id;
}

/** Books the stay from `from` to `to`, nights from now, and answers the booking's id, expecting it to be made. */
async function bookingOf(app: Application, booker: Account, listingId: string, from = 10, to = 13): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    booker.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const response = await send(app, 'POST', '/bookings', { quoteId }, booker.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

function cancel(app: Application, id: string, canceller: Account): Promise<Response> {
  return send(app, 'POST', `/bookings/${id}/cancel`, undefined, canceller.token);
}

async function readBooking(app: Application, id: string, viewer: Account): Promise<Booking> {
  const response = await send(app, 'GET', `/bookings/${id}`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Booking;
}

async function calendarOf(app: Application, listingId: string, from: number, to: number) {
  const response = await send(
    app,
    'GET',
    `/listings/${listingId}/calendar?from=${daysFromToday(from)}&to=${daysFromToday(to)}`,
  );
  expect(response.status).toBe(200);
  return (await response.json()) as { date: string; available: boolean }[];
}

/** A traveller's booking of a stay `from` days from now, cancelled by the traveller; answers the booking as read back. */
async function cancelledByTraveller(
  app: Application,
  listingId: string,
  guest: Account,
  from: number,
): Promise<Booking> {
  const id = await bookingOf(app, guest, listingId, from, from + 3);
  const response = await cancel(app, id, guest);
  expect(response.status).toBe(200);
  return readBooking(app, id, guest);
}

describe('cancelling a confirmed booking', () => {
  it('reads as cancelled, with who cancelled it, when, and what is owed; the refund is owed, never refunded', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId);

    const before = Date.now();
    const response = await cancel(app, id, guest);
    expect(response.status).toBe(200);
    const answered = (await response.json()) as Booking;
    expect(answered.status).toBe('cancelled');

    const booking = await readBooking(app, id, guest);
    expect(booking.status).toBe('cancelled');
    expect(booking.cancellation?.by).toBe('traveller');
    expect(Date.parse(booking.cancellation!.at)).toBeGreaterThanOrEqual(before - 1000);
    expect(Date.parse(booking.cancellation!.at)).toBeLessThanOrEqual(Date.now());
    // Ten days before a moderate stay: everything, the tax included, is owed back.
    expect(booking.cancellation?.refundable).toBe(TOTAL);
    expect(booking.refund).toEqual({ amount: TOTAL, status: 'owed' });
    expect(booking.expiresAt).toBeUndefined();
  });

  it('is cancelled by the host of the listing, who owes back everything, whatever the policy and the days', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 1, 4);

    expect((await cancel(app, id, owner)).status).toBe(200);
    const booking = await readBooking(app, id, owner);
    expect(booking.status).toBe('cancelled');
    expect(booking.cancellation?.by).toBe('host');
    expect(booking.cancellation?.refundable).toBe(TOTAL);
    expect(booking.refund).toEqual({ amount: TOTAL, status: 'owed' });
  });

  it('gives the traveller the policy and days of the booking: a moderate stay 4 days off gives half of the host’s lines and the tax', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const booking = await cancelledByTraveller(app, listingId, guest, 4);
    // Host lines 36000 + 2500 = 38500, half is 19250, plus the tax of 1800.
    expect(booking.refund?.amount).toBe(19_250 + TAX);
  });

  it('keeps the policy the booking was made under when the host changes the listing afterwards', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);

    const changed = await send(
      app,
      'PUT',
      `/listings/${listingId}`,
      { ...DESCRIPTION, cancellationPolicy: 'strict' },
      owner.token,
    );
    expect(changed.status).toBe(200);

    expect((await cancel(app, id, guest)).status).toBe(200);
    const booking = await readBooking(app, id, guest);
    expect(booking.cancellationPolicy).toBe('moderate');
    // Under strict, 10 days off would give half; under the moderate it was made under, all of it.
    expect(booking.refund?.amount).toBe(TOTAL);
  });

  it('gives back only the tax on the day of check-in, under any policy', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const booking = await cancelledByTraveller(app, listingId, guest, 0);
    expect(booking.refund?.amount).toBe(TAX);
  });

  it('frees the nights: they are available again in the calendar, and another traveller can book them', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app, 'guest@example.com');
    const next = await traveller(app, 'next@example.com');
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);

    expect((await calendarOf(app, listingId, 10, 13)).map(day => day.available)).toEqual([false, false, false]);
    expect((await cancel(app, id, guest)).status).toBe(200);

    expect((await calendarOf(app, listingId, 10, 13)).map(day => day.available)).toEqual([true, true, true]);
    const again = await bookingOf(app, next, listingId, 10, 13);
    expect((await readBooking(app, again, next)).status).toBe('confirmed');
  });

  it('is cancelled once: a second cancellation of the same booking is refused, and the booking keeps its first answer', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId);

    expect((await cancel(app, id, guest)).status).toBe(200);
    const first = await readBooking(app, id, guest);

    expect((await cancel(app, id, guest)).status).toBe(409);
    expect((await cancel(app, id, owner)).status).toBe(409);
    expect(await readBooking(app, id, guest)).toEqual(first);
  });

  it('refuses a booking that is not confirmed: a request waiting for the host, or one declined', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');
    const waiting = await bookingOf(app, guest, listingId, 10, 13);
    expect((await cancel(app, waiting, guest)).status).toBe(409);
    expect((await readBooking(app, waiting, guest)).status).toBe('requested');

    expect((await send(app, 'POST', `/bookings/${waiting}/decline`, undefined, owner.token)).status).toBe(200);
    expect((await cancel(app, waiting, guest)).status).toBe(409);
    expect((await readBooking(app, waiting, guest)).status).toBe('declined');
  });

  it('is refused for a stay whose check-in date has passed', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 1, 3);

    // The stay is in the past now: move its check-in to yesterday in the shared database, as time would.
    const database = new DatabaseSync(databasePath());
    database.prepare('UPDATE bookings SET check_in = ? WHERE id = ?').run(daysFromToday(-1), id);
    database.close();

    expect((await cancel(app, id, guest)).status).toBe(409);
    expect((await readBooking(app, id, guest)).status).toBe('confirmed');
  });

  it('is shown to the traveller and the host, and to nobody else: a stranger gets a 404, and so does an unknown id', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const stranger = await traveller(app, 'stranger@example.com');
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId);

    expect((await cancel(app, id, stranger)).status).toBe(404);
    expect((await readBooking(app, id, guest)).status).toBe('confirmed');
    expect((await send(app, 'POST', '/bookings/not-a-booking/cancel', undefined, guest.token)).status).toBe(404);
  });

  it('refuses without a signed-in account', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId);

    expect((await send(app, 'POST', `/bookings/${id}/cancel`)).status).toBe(401);
    expect((await readBooking(app, id, guest)).status).toBe('confirmed');
  });

  it('is listed as cancelled among the traveller’s bookings and the listing’s bookings', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId);
    expect((await cancel(app, id, guest)).status).toBe(200);

    const mine = (await (await send(app, 'GET', '/bookings/mine', undefined, guest.token)).json()) as Booking[];
    expect(mine.find(booking => booking.id === id)?.status).toBe('cancelled');
    const ofListing = (await (
      await send(app, 'GET', `/listings/${listingId}/bookings`, undefined, owner.token)
    ).json()) as Booking[];
    expect(ofListing.find(booking => booking.id === id)?.refund).toEqual({ amount: TOTAL, status: 'owed' });
  });
});
