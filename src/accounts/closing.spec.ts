import { createApplication, Application } from '../app';
import { openFixture, testDatabase } from '../testing/database';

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
  email: string;
  token: string;
}

interface Booking {
  id: string;
  status: string;
  contact?: { email: string };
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
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, email, token };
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

/** Books the stay from `from` to `to`, days from now, and answers the booking's id. */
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

async function close(app: Application, owner: Account): Promise<Response> {
  return send(app, 'POST', '/accounts/me/close', undefined, owner.token);
}

async function signIn(app: Application, email: string, password = PASSWORD): Promise<Response> {
  return send(app, 'POST', '/accounts/login', { email, password });
}

/** Moves the dates of a booking in the database, for stays that are over or end today. */
async function backdate(url: string, id: string, checkIn: string, checkOut: string): Promise<void> {
  const database = await openFixture(url);
  await database.prepare('UPDATE bookings SET check_in = ?, check_out = ? WHERE id = ?').run(checkIn, checkOut, id);
}

describe('closing an account', () => {
  it('needs a signed-in account', async () => {
    const app = await start();
    const response = await send(app, 'POST', '/accounts/me/close');
    expect(response.status).toBe(401);
  });

  it('is refused while a confirmed stay of the traveller is to come, and the account stays open', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    await bookingOf(app, guest, await published(app, owner));

    const response = await close(app, guest);
    expect(response.status).toBe(409);
    expect(((await response.json()) as { message: string }).message).toContain('stay to come');
    expect((await signIn(app, TRAVELLER_EMAIL)).status).toBe(200);
  });

  it('is refused while a stay requested of the host is waiting for its answer', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner, 'request'));
    expect((await readBooking(app, id, guest)).status).toBe('requested');

    expect((await close(app, guest)).status).toBe(409);
  });

  it('is refused for a host while a confirmed booking of one of its listings is to come', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    await bookingOf(app, guest, await published(app, owner));

    expect((await close(app, owner)).status).toBe(409);
    expect((await signIn(app, HOST_EMAIL)).status).toBe(200);
  });

  it('is allowed once the stay is cancelled', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    expect((await send(app, 'POST', `/bookings/${id}/cancel`, undefined, guest.token)).status).toBe(200);

    expect((await close(app, guest)).status).toBe(200);
  });

  it('is allowed once the stay is over, and a stay that checks out today is still to come', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listing = await published(app, owner);
    const over = await bookingOf(app, guest, listing, 10, 13);
    await backdate(databaseUrl, over, daysFromToday(-3), daysFromToday(-1));
    expect((await close(app, guest)).status).toBe(200);
  });

  it('counts a stay checking out tomorrow as to come, and one checking out today as over', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    await backdate(databaseUrl, id, daysFromToday(-2), daysFromToday(1));
    expect((await close(app, guest)).status).toBe(409);

    await backdate(databaseUrl, id, daysFromToday(-2), daysFromToday(0));
    expect((await close(app, guest)).status).toBe(200);
  });

  it('answers a closed account as a signed-out one: its token proves nothing, and it cannot close again', async () => {
    const app = await start();
    const guest = await traveller(app);
    expect((await close(app, guest)).status).toBe(200);

    expect((await send(app, 'GET', '/accounts/me', undefined, guest.token)).status).toBe(401);
    expect((await close(app, guest)).status).toBe(401);
  });

  it('refuses the sign-in of a closed account with the same answer as a wrong password', async () => {
    const app = await start();
    const guest = await traveller(app);
    expect((await close(app, guest)).status).toBe(200);

    const response = await signIn(app, TRAVELLER_EMAIL);
    expect(response.status).toBe(401);
    expect(((await response.json()) as { message: string }).message).toBe('the email or the password is wrong');
  });

  it('frees the email for a new account, which keeps no link to the closed one', async () => {
    const app = await start();
    const guest = await traveller(app);
    expect((await close(app, guest)).status).toBe(200);

    const signedUp = await send(app, 'POST', '/accounts', {
      email: TRAVELLER_EMAIL,
      password: 'a new password',
      roles: ['traveller'],
    });
    expect(signedUp.status).toBe(201);
    const { id } = (await signedUp.json()) as { id: string };
    expect(id).not.toBe(guest.id);

    const signedIn = await signIn(app, TRAVELLER_EMAIL, 'a new password');
    expect(signedIn.status).toBe(200);
    const { token } = (await signedIn.json()) as { token: string };
    const me = (await (await send(app, 'GET', '/accounts/me', undefined, token)).json()) as { id: string };
    expect(me.id).toBe(id);
  });

  it('archives the listings of a closed host, whatever their status', async () => {
    const app = await start();
    const owner = await host(app);
    const live = await published(app, owner);
    const drafted = await send(app, 'POST', '/listings', { ...DESCRIPTION, title: 'Draft' }, owner.token);
    const draftId = ((await drafted.json()) as { id: string }).id;
    const suspended = await published(app, owner, 'instant');
    expect((await send(app, 'POST', `/listings/${suspended}/suspend`, undefined, owner.token)).status).toBe(200);

    expect((await close(app, owner)).status).toBe(200);

    const database = await openFixture(databaseUrl);
    const rows = (await database
      .prepare('SELECT id, status FROM listings WHERE host_id = ? ORDER BY id')
      .all(owner.id)) as { id: string; status: string }[];
    expect(rows.map(row => row.status)).toEqual(['archived', 'archived', 'archived']);
    expect(rows.map(row => row.id).sort()).toEqual([live, draftId, suspended].sort());
  });

  it('drops the holds and favourites of a closed traveller', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listing = await published(app, owner);
    const hold = await send(
      app,
      'POST',
      '/holds',
      { listingId: listing, checkIn: daysFromToday(20), checkOut: daysFromToday(22), guests: 2 },
      guest.token,
    );
    expect(hold.status).toBe(201);
    expect((await send(app, 'POST', `/listings/${listing}/favourite`, undefined, guest.token)).status).toBe(200);
    const database = await openFixture(databaseUrl);
    expect(await database.prepare('SELECT COUNT(*) AS n FROM held_nights').get()).toEqual({ n: 2 });

    expect((await close(app, guest)).status).toBe(200);

    expect((await database.prepare('SELECT COUNT(*) AS n FROM holds').get()) as { n: number }).toEqual({ n: 0 });
    expect((await database.prepare('SELECT COUNT(*) AS n FROM held_nights').get()) as { n: number }).toEqual({ n: 0 });
    expect((await database.prepare('SELECT COUNT(*) AS n FROM favourites').get()) as { n: number }).toEqual({ n: 0 });
  });

  it('removes a closed account from the members of its organisations', async () => {
    const app = await start();
    const owner = await host(app);
    const member = await traveller(app);
    const created = await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, owner.token);
    const orgId = ((await created.json()) as { id: string }).id;
    expect(
      (
        await send(
          app,
          'POST',
          `/organisations/${orgId}/members`,
          { email: TRAVELLER_EMAIL, role: 'viewer' },
          owner.token,
        )
      ).status,
    ).toBe(201);

    expect((await close(app, member)).status).toBe(200);

    const read = await send(app, 'GET', `/organisations/${orgId}`, undefined, owner.token);
    expect(((await read.json()) as { members: unknown[] }).members).toEqual([]);
  });

  it('keeps the booking of a closed traveller for its host, which names no contact for it', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    expect((await readBooking(app, id, owner)).contact).toEqual({ email: TRAVELLER_EMAIL });
    expect((await send(app, 'POST', `/bookings/${id}/cancel`, undefined, guest.token)).status).toBe(200);

    expect((await close(app, guest)).status).toBe(200);

    const after = await readBooking(app, id, owner);
    expect(after.status).toBe('cancelled');
    expect(after.contact).toBeUndefined();
    const database = await openFixture(databaseUrl);
    expect(await database.prepare('SELECT COUNT(*) AS n FROM bookings').get()).toEqual({ n: 1 });
  });

  it('names no contact for a closed host on the bookings of its traveller', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    expect((await readBooking(app, id, guest)).contact).toEqual({ email: HOST_EMAIL });
    expect((await send(app, 'POST', `/bookings/${id}/cancel`, undefined, owner.token)).status).toBe(200);

    expect((await close(app, owner)).status).toBe(200);

    const after = await readBooking(app, id, guest);
    expect(after.status).toBe('cancelled');
    expect(after.contact).toBeUndefined();
  });
});
