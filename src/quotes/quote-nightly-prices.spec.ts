import { testDatabaseUrl } from '../testing/test-database';
import { Application, createApplication } from '../app';
import { openDatabase } from '../database';
import type { NightlyPrice } from './quote';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
type Body = any;
interface Reply {
  status: number;
  body: Body;
}
interface Signed {
  id: string;
  token: string;
}

const PASSWORD = 'correct horse';
const NIGHTLY_PRICE = 12000;
const description = {
  title: 'Sunny loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: NIGHTLY_PRICE,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

const DAY_MS = 24 * 60 * 60 * 1000;
/** `YYYY-MM-DD` for the day `days` after today, in UTC. */
function dayFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

/** Sends a request to `on`, the server it is addressed to, and reads its JSON answer. */
async function call(on: Application, method: string, path: string, body?: unknown, token?: string): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (token !== undefined) {
    headers.authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${on.address}/${on.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
}

async function signInAt(on: Application, email: string, roles: string[]): Promise<Signed> {
  await call(on, 'POST', '/accounts', { email, password: PASSWORD, roles });
  const login = await call(on, 'POST', '/accounts/login', { email, password: PASSWORD });
  const me = await call(on, 'GET', '/accounts/me', undefined, login.body.token);
  return { id: me.body.id, token: login.body.token };
}

/** The nightly prices of the nights from `fromDays` to `toDays` (days from today), as a quote lists them. */
function nightsFromToday(fromDays: number, toDays: number): string[] {
  const nights: string[] = [];
  for (let day = fromDays; day < toDays; day++) {
    nights.push(dayFromToday(day));
  }
  return nights;
}

describe('the price of each night on a quote and a booking', () => {
  let databaseUrl: string;
  let app: Application;
  let host: Signed;
  let traveller: Signed;

  const send = (method: string, path: string, body?: unknown, token?: string) => call(app, method, path, body, token);

  /** A published listing of the host's, with a weekly discount of 10 per cent and nights priced as the host sets them. */
  async function listing(): Promise<string> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/discounts`, { weeklyPercent: 10, monthlyPercent: 0 }, host.token);
    await send('PUT', `/listings/${id}/booking-mode`, { mode: 'instant' }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  }

  /** A season of the listing, from `fromDays` to `toDays` (days from today, the night before `toDays` last), at `nightlyPrice`. */
  async function season(listingId: string, fromDays: number, toDays: number, nightlyPrice: number): Promise<void> {
    const set = await send(
      'POST',
      `/listings/${listingId}/seasonal-prices`,
      { from: dayFromToday(fromDays), to: dayFromToday(toDays), nightlyPrice },
      host.token,
    );
    expect(set.status).toBe(204);
  }

  /** The `nights` line of a quote or a booking: the amount of its lines labelled so. */
  const nightsLineOf = (lines: { label: string; amount: number }[]) =>
    lines.find(line => line.label === 'Nights')?.amount;

  const sumOf = (prices: NightlyPrice[]) => prices.reduce((sum, night) => sum + night.price, 0);

  beforeEach(async () => {
    databaseUrl = await testDatabaseUrl();
    app = await createApplication({ databaseUrl });
    await app.start(0);
    host = await signInAt(app, 'host@example.com', ['host']);
    traveller = await signInAt(app, 'traveller@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  describe('on a quote', () => {
    it('shows each night in date order at its own price, before the discount, and the prices add up to the nights line', async () => {
      const id = await listing();
      // Nights 11 and 12 are a season's, at 15000; the others take the listing's nightly price.
      await season(id, 11, 13, 15000);
      // Seven nights, so the weekly discount applies: it must not change the nights.
      const quote = await send(
        'POST',
        '/quotes',
        { listingId: id, checkIn: dayFromToday(10), checkOut: dayFromToday(17), guests: 1 },
        traveller.token,
      );
      expect(quote.status).toBe(201);

      const read = await send('GET', `/quotes/${quote.body.id}`, undefined, traveller.token);
      expect(read.status).toBe(200);
      const expected = nightsFromToday(10, 17).map((date, index) => ({
        date,
        price: index === 1 || index === 2 ? 15000 : NIGHTLY_PRICE,
      }));
      expect(read.body.nightlyPrices).toEqual(expected);
      // 5 nights at 12000 and 2 at 15000.
      expect(sumOf(read.body.nightlyPrices)).toBe(90000);
      expect(nightsLineOf(read.body.lines)).toBe(90000);
      // The discount is on the nights, and is a line of its own after them.
      expect(read.body.lines).toContainEqual({ label: 'Weekly discount', for: 'host', amount: -9000 });
    });

    it('lists the nights of a stay that no season covers at the listing nightly price', async () => {
      const id = await listing();
      const quote = await send(
        'POST',
        '/quotes',
        { listingId: id, checkIn: dayFromToday(10), checkOut: dayFromToday(12), guests: 1 },
        traveller.token,
      );
      const read = await send('GET', `/quotes/${quote.body.id}`, undefined, traveller.token);
      expect(read.body.nightlyPrices).toEqual([
        { date: dayFromToday(10), price: NIGHTLY_PRICE },
        { date: dayFromToday(11), price: NIGHTLY_PRICE },
      ]);
      expect(nightsLineOf(read.body.lines)).toBe(2 * NIGHTLY_PRICE);
    });
  });

  describe('on a booking', () => {
    it('shows the nights of its quote', async () => {
      const id = await listing();
      await season(id, 11, 12, 15000);
      const quote = await send(
        'POST',
        '/quotes',
        { listingId: id, checkIn: dayFromToday(10), checkOut: dayFromToday(13), guests: 1 },
        traveller.token,
      );
      const quoted = await send('GET', `/quotes/${quote.body.id}`, undefined, traveller.token);
      const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token);
      expect(booked.status).toBe(201);

      const read = await send('GET', `/bookings/${booked.body.id}`, undefined, traveller.token);
      expect(read.status).toBe(200);
      expect(read.body.nightlyPrices).toEqual(quoted.body.nightlyPrices);
      expect(read.body.nightlyPrices).toEqual([
        { date: dayFromToday(10), price: NIGHTLY_PRICE },
        { date: dayFromToday(11), price: 15000 },
        { date: dayFromToday(12), price: NIGHTLY_PRICE },
      ]);
      expect(sumOf(read.body.nightlyPrices)).toBe(nightsLineOf(read.body.lines));
    });

    it('shows the nights of the new stay once its dates change, at the prices they have now', async () => {
      const id = await listing();
      const quote = await send(
        'POST',
        '/quotes',
        { listingId: id, checkIn: dayFromToday(10), checkOut: dayFromToday(13), guests: 1 },
        traveller.token,
      );
      const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token);
      const bookingId: string = booked.body.id;

      // The new stay runs from day 11 to day 15, and day 13 onwards is a season's, at 20000.
      await season(id, 13, 15, 20000);
      const changed = await send(
        'POST',
        `/bookings/${bookingId}/change-dates`,
        { checkIn: dayFromToday(11), checkOut: dayFromToday(15) },
        traveller.token,
      );
      expect(changed.status).toBe(200);
      expect(changed.body.nightlyPrices).toEqual([
        { date: dayFromToday(11), price: NIGHTLY_PRICE },
        { date: dayFromToday(12), price: NIGHTLY_PRICE },
        { date: dayFromToday(13), price: 20000 },
        { date: dayFromToday(14), price: 20000 },
      ]);
      expect(sumOf(changed.body.nightlyPrices)).toBe(nightsLineOf(changed.body.lines));

      const read = await send('GET', `/bookings/${bookingId}`, undefined, traveller.token);
      expect(read.body.nightlyPrices).toEqual(changed.body.nightlyPrices);
    });

    it('shows no nights for a booking whose nights were never kept, as a booking made before they were', async () => {
      const id = await listing();
      const quote = await send(
        'POST',
        '/quotes',
        { listingId: id, checkIn: dayFromToday(10), checkOut: dayFromToday(12), guests: 1 },
        traveller.token,
      );
      const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token);
      const db = await openDatabase(databaseUrl);
      try {
        await db.run('UPDATE quotes SET nightly_prices = NULL WHERE id = $1', [quote.body.id]);
        await db.run('UPDATE bookings SET nightly_prices = NULL WHERE id = $1', [booked.body.id]);
      } finally {
        await db.close();
      }

      const read = await send('GET', `/bookings/${booked.body.id}`, undefined, traveller.token);
      expect(read.body.nightlyPrices).toEqual([]);
      const quoted = await send('GET', `/quotes/${quote.body.id}`, undefined, traveller.token);
      expect(quoted.body.nightlyPrices).toEqual([]);
    });
  });
});
