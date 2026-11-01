import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application, createApplication } from '../app';

interface Reply {
  status: number;
  // The bodies are read loosely here: each test checks the shape it asserts on.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

const UNDECLARED = { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };
const RULES = { pets: true, smoking: false, events: true, checkInFrom: '16:30', checkOutBefore: '10:00' };
const OTHER_RULES = { pets: false, smoking: true, events: false, checkInFrom: '09:00', checkOutBefore: '12:15' };

const DAY_MS = 86_400_000;
/** The date `days` days from today, as `YYYY-MM-DD`, in UTC: the day the server counts from. */
const daysFromToday = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

describe('the house rules of a listing', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-house-rules-'));
    databasePath = join(folder, 'openstay.db');
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    rmSync(folder, { recursive: true, force: true });
  });

  async function start(): Promise<Application> {
    app = await createApplication({ databasePath });
    await app.start(0);
    return app;
  }

  async function request(
    method: string,
    path: string,
    { body, token }: { body?: unknown; token?: string } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  let accountCount = 0;
  async function accountWith(roles: string[]): Promise<string> {
    const email = `rules${++accountCount}@example.com`;
    expect((await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } })).status).toBe(
      201,
    );
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return signedIn.body.token as string;
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  async function createdListing(token: string): Promise<string> {
    const created = await request('POST', '/listings', { token, body: DESCRIPTION });
    expect(created.status).toBe(201);
    return created.body.id as string;
  }

  async function publishedListing(token: string): Promise<string> {
    const id = await createdListing(token);
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    return id;
  }

  const declare = (token: string | undefined, id: string, rules: unknown) =>
    request('PUT', `/listings/${id}/house-rules`, { token, body: rules });

  /** A quote for two guests on the listing, one night, starting in ten days. Returns the quote's id. */
  async function quoteFor(token: string, listing: string): Promise<string> {
    const given = await request('POST', '/quotes', {
      token,
      body: { listingId: listing, checkIn: daysFromToday(10), checkOut: daysFromToday(11), guests: 2 },
    });
    expect(given.status).toBe(201);
    return given.body.id as string;
  }

  describe('reading and declaring them', () => {
    it('are undeclared until the host declares them: nothing allowed, arrival from 15:00, departure before 11:00', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      expect((await request('GET', `/listings/${id}`, { token })).body.houseRules).toEqual(UNDECLARED);
    });

    it('are declared as a whole, answered as the listing, and read back', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      const declared = await declare(token, id, RULES);
      expect(declared.status).toBe(200);
      expect(declared.body).toMatchObject({ id, houseRules: RULES });
      expect((await request('GET', `/listings/${id}`, { token })).body.houseRules).toEqual(RULES);
    });

    it('replace all of them when declared again', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await declare(token, id, RULES);
      const replaced = await declare(token, id, OTHER_RULES);
      expect(replaced.body.houseRules).toEqual(OTHER_RULES);
      expect((await request('GET', `/listings/${id}`, { token })).body.houseRules).toEqual(OTHER_RULES);
    });

    it('accept the first and the last minute of the day as times', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      const declared = await declare(token, id, { ...UNDECLARED, checkInFrom: '00:00', checkOutBefore: '23:59' });
      expect(declared.status).toBe(200);
      expect(declared.body.houseRules).toMatchObject({ checkInFrom: '00:00', checkOutBefore: '23:59' });
    });

    it('are shown to anyone who sees a published listing', async () => {
      await start();
      const token = await host();
      const id = await publishedListing(token);
      await declare(token, id, RULES);
      expect((await request('GET', `/listings/${id}`)).body.houseRules).toEqual(RULES);
    });

    it('are not changed by an edit of the listing’s description', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await declare(token, id, RULES);
      await request('PUT', `/listings/${id}`, { token, body: { ...DESCRIPTION, title: 'Renamed' } });
      expect((await request('GET', `/listings/${id}`, { token })).body.houseRules).toEqual(RULES);
    });
  });

  describe('when they are refused', () => {
    it.each(['25:00', 'noon', '24:00', '9:00', '12:60', '1200', '12:00 ', ' 12:00', '12:5', '12:00:00'])(
      'refuses the check-in time %p with 422',
      async time => {
        await start();
        const token = await host();
        const id = await createdListing(token);
        expect((await declare(token, id, { ...UNDECLARED, checkInFrom: time })).status).toBe(422);
      },
    );

    it.each(['25:00', 'noon', '24:00', '9:00', '12:60'])('refuses the check-out time %p with 422', async time => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      expect((await declare(token, id, { ...UNDECLARED, checkOutBefore: time })).status).toBe(422);
    });

    it('refuses a refused declaration without changing the rules the listing had', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await declare(token, id, RULES);
      expect((await declare(token, id, { ...OTHER_RULES, checkInFrom: '25:00' })).status).toBe(422);
      expect((await request('GET', `/listings/${id}`, { token })).body.houseRules).toEqual(RULES);
    });

    it('refuses a flag that is not true or false with 400', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      expect((await declare(token, id, { ...RULES, pets: 'yes' })).status).toBe(400);
      expect((await declare(token, id, { ...RULES, smoking: 1 })).status).toBe(400);
    });

    it('refuses a missing field, or a time that is not text, with 400', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      const withoutEvents: Record<string, unknown> = { ...RULES };
      delete withoutEvents.events;
      const withoutCheckIn: Record<string, unknown> = { ...RULES };
      delete withoutCheckIn.checkInFrom;
      expect((await declare(token, id, withoutEvents)).status).toBe(400);
      expect((await declare(token, id, withoutCheckIn)).status).toBe(400);
      expect((await declare(token, id, { ...RULES, checkOutBefore: 1100 })).status).toBe(400);
    });

    it('refuses without a signed-in account with 401', async () => {
      await start();
      const id = await createdListing(await host());
      expect((await declare(undefined, id, RULES)).status).toBe(401);
    });

    it('is declared by its host only: another host or a traveller is refused with 403', async () => {
      await start();
      const id = await publishedListing(await host());
      expect((await declare(await host(), id, RULES)).status).toBe(403);
      expect((await declare(await traveller(), id, RULES)).status).toBe(403);
    });

    it('treats a listing the caller cannot see as absent: 404, for a draft of another host', async () => {
      await start();
      const id = await createdListing(await host());
      expect((await declare(await host(), id, RULES)).status).toBe(404);
    });

    it('changes no more once the listing is archived: 409, and the rules it had stay', async () => {
      await start();
      const token = await host();
      const id = await createdListing(token);
      await declare(token, id, RULES);
      await request('POST', `/listings/${id}/archive`, { token });
      expect((await declare(token, id, OTHER_RULES)).status).toBe(409);
      expect((await request('GET', `/listings/${id}`, { token })).body.houseRules).toEqual(RULES);
    });
  });

  describe('what a quote and a booking keep', () => {
    it('a quote shows the rules and times the listing had when it was given', async () => {
      await start();
      const hostToken = await host();
      const token = await traveller();
      const id = await publishedListing(hostToken);
      await declare(hostToken, id, RULES);
      const earlier = await quoteFor(token, id);

      await declare(hostToken, id, OTHER_RULES);
      expect((await request('GET', `/quotes/${earlier}`, { token })).body.houseRules).toEqual(RULES);
      const later = await quoteFor(token, id);
      expect((await request('GET', `/quotes/${later}`, { token })).body.houseRules).toEqual(OTHER_RULES);
    });

    it('a quote for a listing with no rules declared shows the undeclared rules', async () => {
      await start();
      const token = await traveller();
      const id = await publishedListing(await host());
      const quote = await quoteFor(token, id);
      expect((await request('GET', `/quotes/${quote}`, { token })).body.houseRules).toEqual(UNDECLARED);
    });

    it('a booking keeps the rules its quote showed, whatever the listing says afterwards', async () => {
      await start();
      const hostToken = await host();
      const token = await traveller();
      const id = await publishedListing(hostToken);
      await declare(hostToken, id, RULES);
      const quote = await quoteFor(token, id);
      const booked = await request('POST', '/bookings', { token, body: { quoteId: quote } });
      expect(booked.status).toBe(201);

      await declare(hostToken, id, OTHER_RULES);
      const bookingId = booked.body.id as string;
      expect((await request('GET', `/bookings/${bookingId}`, { token })).body.houseRules).toEqual(RULES);
      expect((await request('GET', `/bookings/${bookingId}`, { token: hostToken })).body.houseRules).toEqual(RULES);
      expect((await request('GET', '/bookings/mine', { token })).body[0].houseRules).toEqual(RULES);
      expect((await request('GET', `/listings/${id}/bookings`, { token: hostToken })).body[0].houseRules).toEqual(
        RULES,
      );
    });

    it('a request waiting for its host keeps the rules its quote showed, and so does the booking once accepted', async () => {
      await start();
      const hostToken = await host();
      const token = await traveller();
      const id = await publishedListing(hostToken);
      await declare(hostToken, id, RULES);
      await request('PUT', `/listings/${id}/booking-mode`, { token: hostToken, body: { mode: 'request' } });
      const quote = await quoteFor(token, id);
      const requested = await request('POST', '/bookings', { token, body: { quoteId: quote } });
      expect(requested.status).toBe(201);
      const bookingId = requested.body.id as string;

      await declare(hostToken, id, OTHER_RULES);
      expect((await request('GET', `/bookings/${bookingId}`, { token })).body).toMatchObject({
        status: 'requested',
        houseRules: RULES,
      });
      const accepted = await request('POST', `/bookings/${bookingId}/accept`, { token: hostToken });
      expect(accepted.body).toMatchObject({ status: 'confirmed', houseRules: RULES });
    });
  });
});
