import { createHmac } from 'node:crypto';
import { createApplication, Application } from './app';
import { checkClockOffset, clockIso, clockNow, setClockOffsetDays } from './clock';
import { testDatabase } from './testing/database';

const DAY_MS = 86_400_000;
const SECRET = 'whsec_clock_secret';

afterEach(() => {
  setClockOffsetDays(0);
});

describe('the OpenStay clock', () => {
  it('is the machine’s time moved by the offset in days', () => {
    setClockOffsetDays(3);
    expect(Math.abs(clockNow() - Date.now() - 3 * DAY_MS)).toBeLessThan(1000);
    // Two reads of the clock are a few milliseconds apart, so the text is compared with the clock within a second.
    expect(Math.abs(Date.parse(clockIso()) - clockNow())).toBeLessThan(1000);
  });

  it('moves back for a negative offset, and is the machine’s time when none is set', () => {
    setClockOffsetDays(-2);
    expect(Math.abs(clockNow() - Date.now() + 2 * DAY_MS)).toBeLessThan(1000);
    setClockOffsetDays(0);
    expect(Math.abs(clockNow() - Date.now())).toBeLessThan(1000);
  });

  it('takes an offset that is a whole number of days, and refuses any other', () => {
    expect(checkClockOffset(-2)).toBe(-2);
    expect(checkClockOffset(0)).toBe(0);
    for (const bad of [1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => checkClockOffset(bad)).toThrow('CLOCK_OFFSET_DAYS is a whole number of days');
    }
  });

  it('refuses an application whose offset is not a whole number, before it opens the database', async () => {
    await expect(createApplication({ databaseUrl: await testDatabase(), clockOffsetDays: 1.5 })).rejects.toThrow(
      'CLOCK_OFFSET_DAYS is a whole number of days',
    );
  });
});

describe('the age of a provider’s webhook keeps the machine’s time', () => {
  let app: Application | undefined;

  afterEach(async () => {
    await app?.stop();
    app = undefined;
  });

  /** The provider's signed delivery of an event that changes nothing, sent at machine time `seconds`. */
  function deliver(server: Application, seconds: number) {
    const body = JSON.stringify({ id: `evt_${seconds}`, type: 'clock.checked', created: seconds, data: {} });
    const signature = createHmac('sha256', SECRET).update(`${seconds}.${body}`).digest('hex');
    return fetch(`${server.address}/${server.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'provider-signature': `t=${seconds},v1=${signature}` },
      body,
    });
  }

  it('accepts a webhook signed now while OpenStay’s clock is ten days ahead, and refuses one more than five minutes old', async () => {
    app = await createApplication({
      databaseUrl: await testDatabase(),
      clockOffsetDays: 10,
      paymentWebhookSecret: SECRET,
      jobsIntervalSeconds: 60,
    });
    await app.start(0);
    const now = Math.floor(Date.now() / 1000);
    expect((await deliver(app, now)).status).toBe(200);
    expect((await deliver(app, now - 6 * 60)).status).toBe(400);
  });
});

describe('the calendar reads OpenStay’s time', () => {
  const DESCRIPTION = {
    title: 'Harbour loft',
    city: 'Lisbon',
    capacity: 2,
    nightlyPrice: 12000,
    cleaningFee: 2500,
    cancellationPolicy: 'moderate',
  };

  /** The date `days` after the machine's today, as `YYYY-MM-DD` in UTC. */
  function daysFromToday(days: number): string {
    return new Date(Math.floor(Date.now() / DAY_MS) * DAY_MS + days * DAY_MS).toISOString().slice(0, 10);
  }

  async function call(server: Application, method: string, path: string, body?: unknown, token?: string) {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (token !== undefined) headers.authorization = `Bearer ${token}`;
    return fetch(`${server.address}/${server.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function signedIn(server: Application, email: string, roles: string[]): Promise<string> {
    await call(server, 'POST', '/accounts', { email, password: 'correct horse', roles });
    const login = await call(server, 'POST', '/accounts/login', { email, password: 'correct horse' });
    return ((await login.json()) as { token: string }).token;
  }

  it('frees the night of a request whose time has passed by OpenStay’s clock, on a server whose clock is ahead', async () => {
    const databaseUrl = await testDatabase();
    const first = await createApplication({ databaseUrl, jobsIntervalSeconds: 60 });
    await first.start(0);
    const hostToken = await signedIn(first, 'host@example.com', ['host']);
    const guestToken = await signedIn(first, 'traveller@example.com', ['traveller']);
    const listing = await call(first, 'POST', '/listings', DESCRIPTION, hostToken);
    const listingId = ((await listing.json()) as { id: string }).id;
    expect((await call(first, 'POST', `/listings/${listingId}/publish`, undefined, hostToken)).status).toBe(200);
    expect(
      (await call(first, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, hostToken)).status,
    ).toBe(200);
    const quote = await call(
      first,
      'POST',
      '/quotes',
      { listingId, checkIn: daysFromToday(10), checkOut: daysFromToday(11), guests: 1 },
      guestToken,
    );
    const quoteId = ((await quote.json()) as { id: string }).id;
    expect((await call(first, 'POST', '/bookings', { quoteId }, guestToken)).status).toBe(201);

    const calendarOf = async (server: Application) =>
      (await (
        await call(server, 'GET', `/listings/${listingId}/calendar?from=${daysFromToday(10)}&to=${daysFromToday(11)}`)
      ).json()) as { date: string; available: boolean }[];
    expect((await calendarOf(first))[0].available).toBe(false);
    await first.stop();

    // Two days later by OpenStay's clock the request's day has passed (a day of waiting): its night is free again.
    const later = await createApplication({ databaseUrl, jobsIntervalSeconds: 60, clockOffsetDays: 2 });
    await later.start(0);
    try {
      expect((await calendarOf(later))[0].available).toBe(true);
    } finally {
      await later.stop();
    }
  });
});
