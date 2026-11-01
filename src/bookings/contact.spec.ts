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
  cancellationPolicy: 'flexible',
};

const DAY_MS = 86_400_000;

/** The date `days` days from today, as `YYYY-MM-DD`, in UTC: the day the server counts from. */
function daysFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

describe('who may contact whom', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-contact-'));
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
    { body, token, headers = {} }: { body?: unknown; token?: string; headers?: Record<string, string> } = {},
  ): Promise<Reply> {
    const sent: Record<string, string> = { ...headers };
    if (body !== undefined) {
      sent['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      sent.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers: sent,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  let accountCount = 0;
  /** Creates and signs in an account with `roles`; returns its id, email and token. */
  async function accountWith(roles: string[]): Promise<{ id: string; email: string; token: string }> {
    const email = `contact${++accountCount}@example.com`;
    const created = await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } });
    expect(created.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return { id: created.body.id as string, email, token: signedIn.body.token as string };
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  /** Creates a listing for `token`, publishes it, sets its booking mode, and returns its id. */
  async function listingIn(token: string, mode: 'instant' | 'request'): Promise<string> {
    const created = await request('POST', '/listings', { token, body: DESCRIPTION });
    const id = created.body.id as string;
    await request('POST', `/listings/${id}/publish`, { token });
    expect((await request('PUT', `/listings/${id}/booking-mode`, { token, body: { mode } })).status).toBe(200);
    return id;
  }

  /** Books a stay of two nights, starting `startsIn` days from today, and returns the booking's id (201). */
  async function bookedStay(token: string, listingId: string, startsIn = 10): Promise<string> {
    const asked = await request('POST', '/quotes', {
      token,
      body: {
        listingId,
        checkIn: daysFromToday(startsIn),
        checkOut: daysFromToday(startsIn + 2),
        guests: 2,
      },
    });
    expect(asked.status).toBe(201);
    const booked = await request('POST', '/bookings', { token, body: { quoteId: asked.body.id } });
    expect(booked.status).toBe(201);
    return booked.body.id as string;
  }

  /** Moves a waiting request’s time into the past, as if its host had not decided in time. */
  function lapse(bookingId: string): void {
    const database = new DatabaseSync(databasePath);
    try {
      database
        .prepare('UPDATE bookings SET expires_at = ? WHERE id = ?')
        .run(new Date(Date.now() - 60_000).toISOString(), bookingId);
    } finally {
      database.close();
    }
  }

  it('shows neither party the other while a request waits', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'request');
    const travellerAccount = await traveller();
    const id = await bookedStay(travellerAccount.token, listing);

    const asTraveller = await request('GET', `/bookings/${id}`, { token: travellerAccount.token });
    const asHost = await request('GET', `/bookings/${id}`, { token: hostAccount.token });

    expect(asTraveller.body.status).toBe('requested');
    expect(asTraveller.body).not.toHaveProperty('contact');
    expect(asHost.body).not.toHaveProperty('contact');
  });

  it('shows the host’s email to the traveller and the traveller’s email to the host once the request is accepted', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'request');
    const travellerAccount = await traveller();
    const id = await bookedStay(travellerAccount.token, listing);

    expect((await request('POST', `/bookings/${id}/accept`, { token: hostAccount.token })).status).toBe(200);

    const asTraveller = await request('GET', `/bookings/${id}`, { token: travellerAccount.token });
    const asHost = await request('GET', `/bookings/${id}`, { token: hostAccount.token });
    expect(asTraveller.body.contact).toEqual({ email: hostAccount.email });
    expect(asHost.body.contact).toEqual({ email: travellerAccount.email });
  });

  it('shows contact at once on an instant booking', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'instant');
    const travellerAccount = await traveller();
    const id = await bookedStay(travellerAccount.token, listing);

    expect((await request('GET', `/bookings/${id}`, { token: travellerAccount.token })).body.contact).toEqual({
      email: hostAccount.email,
    });
    expect((await request('GET', `/bookings/${id}`, { token: hostAccount.token })).body.contact).toEqual({
      email: travellerAccount.email,
    });
  });

  it('never shows contact for a request that was declined', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'request');
    const travellerAccount = await traveller();
    const id = await bookedStay(travellerAccount.token, listing);

    expect((await request('POST', `/bookings/${id}/decline`, { token: hostAccount.token })).status).toBe(200);

    expect((await request('GET', `/bookings/${id}`, { token: travellerAccount.token })).body).not.toHaveProperty(
      'contact',
    );
    expect((await request('GET', `/bookings/${id}`, { token: hostAccount.token })).body).not.toHaveProperty('contact');
  });

  it('never shows contact for a request that expired', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'request');
    const travellerAccount = await traveller();
    const id = await bookedStay(travellerAccount.token, listing);
    lapse(id);

    const asTraveller = await request('GET', `/bookings/${id}`, { token: travellerAccount.token });
    expect(asTraveller.body.status).toBe('expired');
    expect(asTraveller.body).not.toHaveProperty('contact');
    expect((await request('GET', `/bookings/${id}`, { token: hostAccount.token })).body).not.toHaveProperty('contact');
  });

  it('still shows contact for a booking that was confirmed and then cancelled, to both parties', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'instant');
    const travellerAccount = await traveller();
    const id = await bookedStay(travellerAccount.token, listing);

    expect((await request('POST', `/bookings/${id}/cancel`, { token: travellerAccount.token })).status).toBe(200);

    expect((await request('GET', `/bookings/${id}`, { token: travellerAccount.token })).body.contact).toEqual({
      email: hostAccount.email,
    });
    expect((await request('GET', `/bookings/${id}`, { token: hostAccount.token })).body.contact).toEqual({
      email: travellerAccount.email,
    });
  });

  it('gives each party the other’s contact in the lists of bookings too, and never a stranger', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'instant');
    const travellerAccount = await traveller();
    const id = await bookedStay(travellerAccount.token, listing);

    const mine = (await request('GET', '/bookings/mine', { token: travellerAccount.token })).body as {
      id: string;
      contact?: { email: string };
    }[];
    const forHost = (await request('GET', `/listings/${listing}/bookings`, { token: hostAccount.token })).body as {
      id: string;
      contact?: { email: string };
    }[];
    expect(mine.find(booking => booking.id === id)?.contact).toEqual({ email: hostAccount.email });
    expect(forHost.find(booking => booking.id === id)?.contact).toEqual({ email: travellerAccount.email });

    const stranger = await traveller();
    expect((await request('GET', `/bookings/${id}`, { token: stranger.token })).status).toBe(404);
  });

  it('answers the host’s accept with the traveller’s contact, once the request is confirmed', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'request');
    const travellerAccount = await traveller();
    const id = await bookedStay(travellerAccount.token, listing);

    const accepted = await request('POST', `/bookings/${id}/accept`, { token: hostAccount.token });

    expect(accepted.body.contact).toEqual({ email: travellerAccount.email });
  });
});
