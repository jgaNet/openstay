import { testDatabaseUrl } from '../testing/test-database';
import { Application, createApplication } from '../app';

interface Reply {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
  body: any;
}

interface Signed {
  id: string;
  token: string;
}

const PASSWORD = 'correct horse';
const DAY_MS = 24 * 60 * 60 * 1000;
const description = {
  title: 'Sunny loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'flexible',
};

/** `YYYY-MM-DD` for the day `days` after today, in UTC: quotes are only given from today on. */
function dayFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

describe('a promotion code used by a booking', () => {
  let app: Application;
  let host: Signed;
  let traveller: Signed;
  let listingId: string;

  async function send(method: string, path: string, body?: unknown, token?: string): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app.address}/${app.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  }

  async function signIn(email: string, roles: string[]): Promise<Signed> {
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, token: login.body.token };
  }

  /** A quote for the nights starting `startDay` days from today, `nights` of them, with `code` if given. */
  async function quote(startDay: number, nights: number, code?: string): Promise<Reply> {
    return send(
      'POST',
      '/quotes',
      {
        listingId,
        checkIn: dayFromToday(startDay),
        checkOut: dayFromToday(startDay + nights),
        guests: 1,
        code,
      },
      traveller.token,
    );
  }

  /** A quote for the stay, then the booking made from it. */
  async function bookWith(startDay: number, nights: number, code?: string): Promise<Reply> {
    const given = await quote(startDay, nights, code);
    expect(given.status).toBe(201);
    return send('POST', '/bookings', { quoteId: given.body.id }, traveller.token);
  }

  async function codeOf(code: string): Promise<{ usesLeft: number; uses: number } | undefined> {
    const listed = await send('GET', `/listings/${listingId}/codes`, undefined, host.token);
    return listed.body.find((entry: { code: string }) => entry.code === code);
  }

  beforeEach(async () => {
    app = await createApplication({ databaseUrl: await testDatabaseUrl() });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    listingId = (await send('POST', '/listings', description, host.token)).body.id;
    await send('POST', `/listings/${listingId}/publish`, undefined, host.token);
  });

  afterEach(async () => {
    await app.stop();
  });

  it('takes one use of the code when a booking is made from a quote that applied it, and prices it as the quote did', async () => {
    await send('POST', `/listings/${listingId}/codes`, { code: 'WELCOME', percent: 10, uses: 2 }, host.token);

    const given = await quote(10, 10, 'welcome');
    const priced = (await send('GET', `/quotes/${given.body.id}`, undefined, traveller.token)).body;
    const booked = await send('POST', '/bookings', { quoteId: given.body.id }, traveller.token);
    expect(booked.status).toBe(201);

    const booking = (await send('GET', `/bookings/${booked.body.id}`, undefined, traveller.token)).body;
    expect(booking.total).toBe(priced.total);
    expect(booking.lines).toEqual(priced.lines);
    expect(priced.code).toBe('WELCOME');
    expect(await codeOf('WELCOME')).toMatchObject({ uses: 2, usesLeft: 1 });
  });

  it('takes no use of the code for a quote that did not apply it, or of a booking made with none', async () => {
    // A weekly discount of 10 % is larger than the code's 1 %, so the code is not the discount the stay gets.
    await send('PUT', `/listings/${listingId}/discounts`, { weeklyPercent: 10, monthlyPercent: 0 }, host.token);
    await send('POST', `/listings/${listingId}/codes`, { code: 'SMALL', percent: 1, uses: 2 }, host.token);
    expect((await bookWith(10, 10, 'SMALL')).status).toBe(201);
    expect((await bookWith(30, 10)).status).toBe(201);
    expect(await codeOf('SMALL')).toMatchObject({ usesLeft: 2 });
  });

  it('refuses a quote with a code that has no uses left', async () => {
    await send('POST', `/listings/${listingId}/codes`, { code: 'ONEOFF', percent: 10, uses: 1 }, host.token);
    expect((await bookWith(10, 3, 'ONEOFF')).status).toBe(201);

    const reply = await quote(20, 3, 'ONEOFF');
    expect(reply.status).toBe(422);
  });

  it('refuses the second of two bookings made with the last use, which takes it once', async () => {
    await send('POST', `/listings/${listingId}/codes`, { code: 'LASTONE', percent: 10, uses: 1 }, host.token);
    const first = await quote(10, 3, 'LASTONE');
    const second = await quote(20, 3, 'LASTONE');
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);

    expect((await send('POST', '/bookings', { quoteId: first.body.id }, traveller.token)).status).toBe(201);
    const refused = await send('POST', '/bookings', { quoteId: second.body.id }, traveller.token);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe('the promotion code has no uses left');
    expect(await codeOf('LASTONE')).toMatchObject({ usesLeft: 0 });
  });

  it('lets exactly one of two bookings made at the same moment with the last use be made', async () => {
    await send('POST', `/listings/${listingId}/codes`, { code: 'RACE', percent: 10, uses: 1 }, host.token);
    const first = await quote(10, 3, 'RACE');
    const second = await quote(20, 3, 'RACE');

    const sent = await Promise.all([
      send('POST', '/bookings', { quoteId: first.body.id }, traveller.token),
      send('POST', '/bookings', { quoteId: second.body.id }, traveller.token),
    ]);
    expect(sent.map(reply => reply.status).sort()).toEqual([201, 409]);
    expect(await codeOf('RACE')).toMatchObject({ usesLeft: 0 });
  });

  it('does not give the use back when the booking is cancelled', async () => {
    await send('POST', `/listings/${listingId}/codes`, { code: 'KEEP', percent: 10, uses: 1 }, host.token);
    const booked = await bookWith(10, 3, 'KEEP');
    expect(booked.status).toBe(201);

    const cancelled = await send('POST', `/bookings/${booked.body.id}/cancel`, undefined, traveller.token);
    expect(cancelled.status).toBe(200);
    expect(await codeOf('KEEP')).toMatchObject({ usesLeft: 0 });
    expect((await quote(20, 3, 'KEEP')).status).toBe(422);
  });

  it('keeps the code’s discount when the traveller changes the dates of the booking, without taking a use again', async () => {
    await send('POST', `/listings/${listingId}/codes`, { code: 'MOVE', percent: 10, uses: 2 }, host.token);
    const booked = await bookWith(10, 10, 'MOVE');
    expect(booked.status).toBe(201);

    const moved = await send(
      'POST',
      `/bookings/${booked.body.id}/change-dates`,
      { checkIn: dayFromToday(40), checkOut: dayFromToday(44) },
      traveller.token,
    );
    expect(moved.status).toBe(200);
    // Four nights at 12 000 cents, 10 % of them off.
    const discount = moved.body.lines.find((line: { label: string }) => line.label === 'Promotion discount');
    expect(discount).toEqual({ label: 'Promotion discount', for: 'host', amount: -4800 });
    expect(moved.body.total).toBe(48000 + 2500 - 4800);
    expect(await codeOf('MOVE')).toMatchObject({ usesLeft: 1 });
  });
});
