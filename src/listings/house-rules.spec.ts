import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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
const description = {
  title: 'Sunny loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};
const DEFAULTS = { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };
const RULES = { pets: true, smoking: false, events: true, checkInFrom: '16:30', checkOutBefore: '10:00' };

const DAY_MS = 24 * 60 * 60 * 1000;
/** `YYYY-MM-DD` for the day `days` after today, in UTC. */
function dayFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

describe('the house rules', () => {
  let app: Application;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;

  async function start(databasePath: string, options: { bookingRequestTtlSeconds?: number } = {}) {
    const started = await createApplication({ databasePath, ...options });
    await started.start(0);
    return started;
  }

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

  const create = (signed: Signed = host) => send('POST', '/listings', description, signed.token);
  const declare = (id: string, body: unknown, signed: Signed = host) =>
    send('PUT', `/listings/${id}/house-rules`, body, signed.token);
  const read = async (id: string) => (await send('GET', `/listings/${id}`, undefined, host.token)).body.houseRules;

  /** A published listing of the host's, with a booking mode of `mode`. */
  async function publishedListing(mode: 'instant' | 'request' = 'instant', signed: Signed = host): Promise<string> {
    const id = (await create(signed)).body.id;
    await send('PUT', `/listings/${id}/booking-mode`, { mode }, signed.token);
    await send('POST', `/listings/${id}/publish`, undefined, signed.token);
    return id;
  }

  /** A quote for a night from tomorrow on the listing, and the booking made from it. */
  async function quoteAndBook(listingId: string): Promise<{ quoteId: string; bookingId: string }> {
    const quote = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(1), checkOut: dayFromToday(3), guests: 1 },
      traveller.token,
    );
    const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token);
    return { quoteId: quote.body.id, bookingId: booked.body.id };
  }

  beforeEach(async () => {
    app = await start(':memory:');
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  it('is the defaults until the host declares them, and a listing shows them', async () => {
    const id = (await create()).body.id;
    expect(await read(id)).toEqual(DEFAULTS);
  });

  it('is declared as a whole, and the listing answers with it', async () => {
    const id = (await create()).body.id;
    const reply = await declare(id, RULES);
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ id, ...description, houseRules: RULES });
    expect(await read(id)).toEqual(RULES);
  });

  it('is replaced by a later declaration, and every field is declared again', async () => {
    const id = (await create()).body.id;
    await declare(id, RULES);
    await declare(id, { ...DEFAULTS, pets: true });
    expect(await read(id)).toEqual({ ...DEFAULTS, pets: true });
  });

  it('accepts the whole day, from 00:00 to 23:59', async () => {
    const id = (await create()).body.id;
    expect((await declare(id, { ...RULES, checkInFrom: '00:00', checkOutBefore: '23:59' })).status).toBe(200);
    expect(await read(id)).toMatchObject({ checkInFrom: '00:00', checkOutBefore: '23:59' });
  });

  it('refuses a time that is not HH:MM from 00:00 to 23:59 with 422, and keeps the rules as they were', async () => {
    const id = (await create()).body.id;
    await declare(id, RULES);
    for (const time of ['25:00', 'noon', '24:00', '9:00', '12:60', '12:5', '12:00:00', '']) {
      expect((await declare(id, { ...RULES, checkInFrom: time })).status).toBe(422);
      expect((await declare(id, { ...RULES, checkOutBefore: time })).status).toBe(422);
    }
    expect(await read(id)).toEqual(RULES);
  });

  it('refuses a flag or a time of the wrong JSON type with 400, and a missing field with 400', async () => {
    const id = (await create()).body.id;
    expect((await declare(id, { ...RULES, pets: 'yes' })).status).toBe(400);
    expect((await declare(id, { ...RULES, smoking: 1 })).status).toBe(400);
    expect((await declare(id, { ...RULES, events: null })).status).toBe(400);
    expect((await declare(id, { ...RULES, checkInFrom: 15 })).status).toBe(400);
    expect((await declare(id, { ...RULES, checkOutBefore: undefined })).status).toBe(400);
    expect((await declare(id, { pets: true })).status).toBe(400);
    expect((await declare(id, ['pets'])).status).toBe(400);
    expect(await read(id)).toEqual(DEFAULTS);
  });

  it('is changed only by the host of the listing, signed in', async () => {
    const published = await publishedListing();
    expect((await send('PUT', `/listings/${published}/house-rules`, RULES)).status).toBe(401);
    expect((await declare(published, RULES, otherHost)).status).toBe(403);
    expect((await declare(published, RULES, traveller)).status).toBe(403);
    expect((await declare('no-such-listing', RULES)).status).toBe(404);
  });

  it('is not changed on a draft by someone other than its host, who sees no such listing', async () => {
    const draft = (await create()).body.id;
    expect((await declare(draft, RULES, otherHost)).status).toBe(404);
  });

  it('is refused on an archived listing with 409', async () => {
    const archived = (await create()).body.id;
    await send('POST', `/listings/${archived}/archive`, undefined, host.token);
    expect((await declare(archived, RULES)).status).toBe(409);
    expect(await read(archived)).toEqual(DEFAULTS);
  });

  it('does not change the description, the status or the amenities', async () => {
    const id = await publishedListing();
    await send('PUT', `/listings/${id}/amenities`, { amenities: ['pool'] }, host.token);
    await declare(id, RULES);
    expect((await send('GET', `/listings/${id}`, undefined, host.token)).body).toMatchObject({
      ...description,
      status: 'published',
      amenities: ['pool'],
      houseRules: RULES,
    });
  });

  it('is shown on a quote as it was when the quote was given, and on its booking', async () => {
    const id = await publishedListing();
    await declare(id, RULES);
    const { quoteId, bookingId } = await quoteAndBook(id);

    await declare(id, { ...DEFAULTS, pets: false, checkInFrom: '08:00', checkOutBefore: '20:00' });
    expect((await send('GET', `/quotes/${quoteId}`, undefined, traveller.token)).body.houseRules).toEqual(RULES);
    expect((await send('GET', `/bookings/${bookingId}`, undefined, traveller.token)).body.houseRules).toEqual(RULES);
  });

  it('is kept by a booking made from a quote, whatever the listing says afterwards', async () => {
    const id = await publishedListing('request');
    await declare(id, RULES);
    const quote = await send(
      'POST',
      '/quotes',
      { listingId: id, checkIn: dayFromToday(1), checkOut: dayFromToday(3), guests: 1 },
      traveller.token,
    );
    const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token);
    await declare(id, { ...RULES, events: false, smoking: true });

    expect((await send('GET', `/bookings/${booked.body.id}`, undefined, host.token)).body.houseRules).toEqual(RULES);
    expect((await send('GET', '/bookings/mine', undefined, traveller.token)).body[0].houseRules).toEqual(RULES);
  });

  it('shows the defaults on a quote and a booking of a listing with no rules declared', async () => {
    const id = await publishedListing();
    const { quoteId, bookingId } = await quoteAndBook(id);
    expect((await send('GET', `/quotes/${quoteId}`, undefined, traveller.token)).body.houseRules).toEqual(DEFAULTS);
    expect((await send('GET', `/bookings/${bookingId}`, undefined, traveller.token)).body.houseRules).toEqual(DEFAULTS);
  });

  it('keeps the rules of a booking through its cancellation', async () => {
    const id = await publishedListing();
    await declare(id, RULES);
    const { bookingId } = await quoteAndBook(id);
    await send('POST', `/bookings/${bookingId}/cancel`, undefined, traveller.token);
    await declare(id, DEFAULTS);
    expect((await send('GET', `/bookings/${bookingId}`, undefined, traveller.token)).body.houseRules).toEqual(RULES);
  });

  it('is kept across a restart on the same file', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'openstay-rules-'));
    const databasePath = join(directory, 'openstay.db');
    try {
      await app.stop();
      app = await start(databasePath);
      host = await signIn('host@example.com', ['host']);
      const id = (await create()).body.id;
      await declare(id, RULES);
      await app.stop();

      app = await start(databasePath);
      expect(await read(id)).toEqual(RULES);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('is the defaults for listings, quotes and bookings made before house rules were kept', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'openstay-rules-'));
    const databasePath = join(directory, 'openstay.db');
    try {
      await app.stop();
      app = await start(databasePath);
      host = await signIn('host@example.com', ['host']);
      traveller = await signIn('traveller@example.com', ['traveller']);
      const id = await publishedListing('instant', host);
      await declare(id, RULES);
      const { quoteId, bookingId } = await quoteAndBook(id);
      await app.stop();

      // Takes the columns away again, as a database from before they existed has them.
      const db = new DatabaseSync(databasePath);
      db.exec('ALTER TABLE listings DROP COLUMN house_rules;');
      db.exec('ALTER TABLE quotes DROP COLUMN house_rules;');
      db.exec('ALTER TABLE bookings DROP COLUMN house_rules;');
      db.close();

      app = await start(databasePath);
      expect(await read(id)).toEqual(DEFAULTS);
      expect((await send('GET', `/quotes/${quoteId}`, undefined, traveller.token)).body.houseRules).toEqual(DEFAULTS);
      expect((await send('GET', `/bookings/${bookingId}`, undefined, traveller.token)).body.houseRules).toEqual(
        DEFAULTS,
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
