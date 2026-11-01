import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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

const RULES = { pets: true, smoking: false, events: false, checkInFrom: '16:30', checkOutBefore: '10:00' };

const DAY_MS = 86_400_000;

/** The date `days` days from today, as `YYYY-MM-DD`, in UTC: the day the server counts from. */
function daysFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

describe('a booking’s conditions', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-conditions-'));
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
  /** Creates and signs in an account with `roles`, and returns its id, email and token. */
  async function accountWith(roles: string[]): Promise<{ id: string; email: string; token: string }> {
    const email = `conditions${++accountCount}@example.com`;
    const created = await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } });
    expect(created.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return { id: created.body.id as string, email, token: signedIn.body.token as string };
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  /** A published listing with the house rules RULES, booked at once unless `mode` says it is on request. */
  async function publishedListing(token: string, mode: 'instant' | 'request' = 'instant'): Promise<string> {
    const created = await request('POST', '/listings', { token, body: DESCRIPTION });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    expect((await request('PUT', `/listings/${id}/booking-mode`, { token, body: { mode } })).status).toBe(200);
    expect((await request('PUT', `/listings/${id}/house-rules`, { token, body: RULES })).status).toBe(200);
    return id;
  }

  /** A stay of `nights` nights starting `startsIn` days from today, for `guests` guests. */
  const stay = (listingId: string, startsIn = 10, nights = 2) => ({
    listingId,
    checkIn: daysFromToday(startsIn),
    checkOut: daysFromToday(startsIn + nights),
    guests: 2,
  });

  /** Asks for a quote on the stay and books it, returning the booking's id, which must be given (201). */
  async function bookStay(token: string, listingId: string, startsIn = 10, nights = 2): Promise<string> {
    const asked = await request('POST', '/quotes', { token, body: stay(listingId, startsIn, nights) });
    expect(asked.status).toBe(201);
    const booked = await request('POST', '/bookings', { token, body: { quoteId: asked.body.id } });
    expect(booked.status).toBe(201);
    return booked.body.id as string;
  }

  const changeDates = (token: string, id: string, startsIn: number, nights = 2) =>
    request('POST', `/bookings/${id}/change-dates`, {
      token,
      body: { checkIn: daysFromToday(startsIn), checkOut: daysFromToday(startsIn + nights) },
    });

  async function conditionsOf(token: string, id: string): Promise<Reply['body']> {
    const reply = await request('GET', `/bookings/${id}/conditions`, { token });
    expect(reply.status).toBe(200);
    return reply.body;
  }

  async function historyOf(token: string, id: string): Promise<{ status: string; by: string | null; at: string }[]> {
    const reply = await request('GET', `/bookings/${id}/history`, { token });
    expect(reply.status).toBe(200);
    return reply.body;
  }

  it('gives an instant booking one version: its own, from when it was made, by its traveller, as its quote showed it', async () => {
    await start();
    const listing = await publishedListing((await host()).token);
    const guest = await traveller();
    const id = await bookStay(guest.token, listing);

    const booking = (await request('GET', `/bookings/${id}`, { token: guest.token })).body;
    const [confirmed] = await historyOf(guest.token, id);

    expect(await conditionsOf(guest.token, id)).toEqual([
      {
        version: 1,
        since: confirmed.at,
        by: guest.id,
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
        guests: 2,
        lines: booking.lines,
        total: booking.total,
        cancellationPolicy: 'moderate',
        houseRules: RULES,
      },
    ]);
  });

  it('gives a request its first version from when it was requested, by the traveller who asked, and keeps it when the host accepts', async () => {
    await start();
    const hostToken = await host();
    const listing = await publishedListing(hostToken.token, 'request');
    const guest = await traveller();
    const id = await bookStay(guest.token, listing);
    const [requested] = await historyOf(guest.token, id);

    const beforeAccepting = await conditionsOf(guest.token, id);
    expect((await request('POST', `/bookings/${id}/accept`, { token: hostToken.token })).status).toBe(200);

    expect(beforeAccepting).toEqual([expect.objectContaining({ version: 1, since: requested.at, by: guest.id })]);
    expect(await conditionsOf(guest.token, id)).toEqual(beforeAccepting);
  });

  it('adds a version when the dates change, from the time of the change, by the traveller who changed them, with the rest as it was', async () => {
    await start();
    const listing = await publishedListing((await host()).token);
    const guest = await traveller();
    const id = await bookStay(guest.token, listing);
    const [first] = await conditionsOf(guest.token, id);

    expect((await changeDates(guest.token, id, 20)).status).toBe(200);

    const booking = (await request('GET', `/bookings/${id}`, { token: guest.token })).body;
    const [changed] = (await historyOf(guest.token, id)).slice(-1);
    const versions = await conditionsOf(guest.token, id);
    expect(versions).toHaveLength(2);
    expect(versions[0]).toEqual(first);
    expect(versions[1]).toEqual({
      version: 2,
      since: changed.at,
      by: guest.id,
      checkIn: daysFromToday(20),
      checkOut: daysFromToday(22),
      guests: 2,
      lines: booking.lines,
      total: booking.total,
      cancellationPolicy: 'moderate',
      houseRules: RULES,
    });
  });

  it('keeps every version, oldest first, as each change is made', async () => {
    await start();
    const listing = await publishedListing((await host()).token);
    const guest = await traveller();
    const id = await bookStay(guest.token, listing, 10, 2);

    expect((await changeDates(guest.token, id, 20, 3)).status).toBe(200);
    expect((await changeDates(guest.token, id, 40, 1)).status).toBe(200);

    const versions = await conditionsOf(guest.token, id);
    expect(versions.map((version: { version: number }) => version.version)).toEqual([1, 2, 3]);
    expect(
      versions.map((version: { checkIn: string; checkOut: string }) => [version.checkIn, version.checkOut]),
    ).toEqual([
      [daysFromToday(10), daysFromToday(12)],
      [daysFromToday(20), daysFromToday(23)],
      [daysFromToday(40), daysFromToday(41)],
    ]);
    expect(versions.map((version: { by: string }) => version.by)).toEqual([guest.id, guest.id, guest.id]);
  });

  it('adds no version for a change that is refused', async () => {
    await start();
    const listing = await publishedListing((await host()).token);
    const guest = await traveller();
    const id = await bookStay(guest.token, listing);
    await bookStay((await traveller()).token, listing, 30, 1);
    const before = await conditionsOf(guest.token, id);

    expect((await changeDates(guest.token, id, 30, 1)).status).toBe(409);

    expect(await conditionsOf(guest.token, id)).toEqual(before);
  });

  it('does not rewrite a version when the listing changes, or the booking is cancelled, afterwards', async () => {
    await start();
    const hostToken = (await host()).token;
    const listing = await publishedListing(hostToken);
    const guest = await traveller();
    const id = await bookStay(guest.token, listing);
    expect((await changeDates(guest.token, id, 20)).status).toBe(200);
    const kept = await conditionsOf(guest.token, id);

    const repriced = await request('PUT', `/listings/${listing}`, {
      token: hostToken,
      body: { ...DESCRIPTION, nightlyPrice: 15000, cancellationPolicy: 'strict' },
    });
    expect(repriced.status).toBe(200);
    expect(
      (await request('PUT', `/listings/${listing}/house-rules`, { token: hostToken, body: { ...RULES, pets: false } }))
        .status,
    ).toBe(200);
    expect((await request('POST', `/bookings/${id}/cancel`, { token: guest.token })).status).toBe(200);

    expect(await conditionsOf(guest.token, id)).toEqual(kept);
  });

  it('lets the traveller, the host, and each member of the host’s organisation read every version, and no one else', async () => {
    await start();
    const owner = await host();
    const listing = await publishedListing(owner.token);
    const organisation = await request('POST', '/organisations', {
      token: owner.token,
      body: { name: 'Harbour Stays' },
    });
    expect(organisation.status).toBe(201);
    expect(
      (
        await request('POST', `/listings/${listing}/move-to-organisation`, {
          token: owner.token,
          body: { organisationId: organisation.body.id },
        })
      ).status,
    ).toBe(200);
    const manager = await accountWith(['host']);
    const viewer = await accountWith(['traveller']);
    expect(
      (
        await request('POST', `/organisations/${organisation.body.id}/members`, {
          token: owner.token,
          body: { email: manager.email, role: 'manager' },
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await request('POST', `/organisations/${organisation.body.id}/members`, {
          token: owner.token,
          body: { email: viewer.email, role: 'viewer' },
        })
      ).status,
    ).toBe(201);
    const guest = await traveller();
    const id = await bookStay(guest.token, listing);
    expect((await changeDates(guest.token, id, 20)).status).toBe(200);

    const versions = await conditionsOf(guest.token, id);
    expect(versions).toHaveLength(2);
    expect(await conditionsOf(owner.token, id)).toEqual(versions);
    expect(await conditionsOf(manager.token, id)).toEqual(versions);
    expect(await conditionsOf(viewer.token, id)).toEqual(versions);
    expect((await request('GET', `/bookings/${id}/conditions`, { token: (await traveller()).token })).status).toBe(404);
    expect((await request('GET', `/bookings/no-such-booking/conditions`, { token: guest.token })).status).toBe(404);
    expect((await request('GET', `/bookings/${id}/conditions`)).status).toBe(401);
  });

  it('refuses the database any change to a version: an update or a delete is an error', async () => {
    await start();
    const listing = await publishedListing((await host()).token);
    const guest = await traveller();
    const id = await bookStay(guest.token, listing);

    const database = new DatabaseSync(databasePath);
    try {
      expect(() => database.prepare('UPDATE booking_conditions SET total = 1 WHERE booking_id = ?').run(id)).toThrow(
        /never changes/,
      );
      expect(() => database.prepare('DELETE FROM booking_conditions WHERE booking_id = ?').run(id)).toThrow(
        /never deleted/,
      );
    } finally {
      database.close();
    }
    expect((await conditionsOf(guest.token, id))[0].total).toBeGreaterThan(0);
  });

  it('keeps the versions for the next server started on the same file', async () => {
    await start();
    const listing = await publishedListing((await host()).token);
    const guest = await traveller();
    const id = await bookStay(guest.token, listing);
    expect((await changeDates(guest.token, id, 20)).status).toBe(200);
    const versions = await conditionsOf(guest.token, id);
    await app!.stop();
    app = undefined;

    await start();

    expect(await conditionsOf(guest.token, id)).toEqual(versions);
  });
});
