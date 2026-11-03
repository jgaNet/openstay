import { DAY_MS } from '../dates';
import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

interface Account {
  id: string;
  token: string;
}

interface NightlyPrice {
  date: string;
  price: number;
}

interface Line {
  label: string;
  for: string;
  amount: number;
}

interface BookingBody {
  id: string;
  checkIn: string;
  checkOut: string;
  nightlyPrices: NightlyPrice[];
  lines: Line[];
  total: number;
}

let databaseUrl: string;
const started: Application[] = [];

beforeEach(async () => {
  databaseUrl = await testDatabase();
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
});

async function start(): Promise<Application> {
  const app = await createApplication({ databaseUrl });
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

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** Books the stay from `from` to `to` days from now, through a quote, and answers the booking as it reads. */
async function booked(app: Application, guest: Account, listingId: string, from: number, to: number) {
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
  const { id } = (await response.json()) as { id: string };
  return read(app, id, guest);
}

async function read(app: Application, id: string, viewer: Account): Promise<BookingBody> {
  const response = await send(app, 'GET', `/bookings/${id}`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as BookingBody;
}

describe('the price of each night on a booking', () => {
  it('shows the nights of the quote the booking was made from, in date order, and they add up to its nights line', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const season = await send(
      app,
      'POST',
      `/listings/${listingId}/seasonal-prices`,
      { from: daysFromToday(11), to: daysFromToday(12), nightlyPrice: 13300 },
      owner.token,
    );
    expect(season.status).toBe(200);

    const booking = await booked(app, guest, listingId, 10, 13);

    expect(booking.nightlyPrices).toEqual([
      { date: daysFromToday(10), price: 10000 },
      { date: daysFromToday(11), price: 13300 },
      { date: daysFromToday(12), price: 10000 },
    ]);
    const nights = booking.lines.find(line => line.label === 'Nights');
    expect(booking.nightlyPrices.reduce((sum, night) => sum + night.price, 0)).toBe(nights?.amount);
  });

  it('shows the nights of the new stay after a change of dates, and not the old ones', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const before = await booked(app, guest, listingId, 10, 13);
    expect(before.nightlyPrices).toHaveLength(3);

    const season = await send(
      app,
      'POST',
      `/listings/${listingId}/seasonal-prices`,
      { from: daysFromToday(21), to: daysFromToday(22), nightlyPrice: 15000 },
      owner.token,
    );
    expect(season.status).toBe(200);
    const changed = await send(
      app,
      'POST',
      `/bookings/${before.id}/change-dates`,
      { checkIn: daysFromToday(20), checkOut: daysFromToday(23) },
      guest.token,
    );
    expect(changed.status).toBe(200);

    const after = await read(app, before.id, guest);
    expect(after.checkIn).toBe(daysFromToday(20));
    expect(after.nightlyPrices).toEqual([
      { date: daysFromToday(20), price: 10000 },
      { date: daysFromToday(21), price: 15000 },
      { date: daysFromToday(22), price: 10000 },
    ]);
    const nights = after.lines.find(line => line.label === 'Nights');
    expect(after.nightlyPrices.reduce((sum, night) => sum + night.price, 0)).toBe(nights?.amount);
  });
});
