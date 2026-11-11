import { createApplication, Application } from '../app';
import { openFixture, testDatabase } from '../testing/database';
import { Service, serviceAnswering } from '../testing/notification-service';

const PASSWORD = 'correct horse';
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};
const HOUSE_RULES = { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };
const ALL_ON = {
  'booking-confirmed': true,
  'booking-requested': true,
  message: true,
  'booking-cancelled': true,
  'email-verification': true,
};

interface Account {
  id: string;
  token: string;
}

let databaseUrl: string;
const started: Application[] = [];
const services: Service[] = [];

beforeEach(async () => {
  databaseUrl = await testDatabase();
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  for (const service of services.splice(0)) {
    await service.close();
  }
});

async function start(notifyUrl?: string): Promise<Application> {
  const app = await createApplication({ databaseUrl, notifyUrl });
  await app.start(0);
  started.push(app);
  return app;
}

async function serviceFor(answer: (received: number) => 'accept' | 'refuse' | 'silent'): Promise<Service> {
  const service = await serviceAnswering(answer);
  services.push(service);
  return service;
}

async function send(app: Application, method: string, path: string, body?: unknown, token?: string, extra = {}) {
  const headers: Record<string, string> = { ...extra };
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
  const DAY_MS = 86_400_000;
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

const host = (app: Application) => account(app, 'host@example.com', ['host']);
const traveller = (app: Application) => account(app, 'guest@example.com', ['traveller']);

/** A published listing of the host, with its house rules set, so that a traveller may book it and write to it. */
async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await send(app, 'PUT', `/listings/${id}/house-rules`, HOUSE_RULES, owner.token)).status).toBe(200);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** Books the stay from a fresh quote, expecting the booking to be made, and answers the booking's id. */
async function bookingOf(app: Application, booker: Account, listingId: string, fromDay = 10): Promise<string> {
  const quoted = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(fromDay), checkOut: daysFromToday(fromDay + 3), guests: 2 },
    booker.token,
  );
  expect(quoted.status).toBe(201);
  const quoteId = ((await quoted.json()) as { id: string }).id;
  const response = await send(app, 'POST', '/bookings', { quoteId }, booker.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function startConversation(app: Application, guest: Account, listingId: string): Promise<string> {
  const response = await send(app, 'POST', '/conversations', { listingId, text: 'Hello' }, guest.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function write(app: Application, writer: Account, conversationId: string, text = 'Another one'): Promise<void> {
  const response = await send(app, 'POST', `/conversations/${conversationId}/messages`, { text }, writer.token);
  expect(response.status).toBe(201);
}

/** The booking notice rows in the database, read directly. */
async function bookingNoticeRows(): Promise<{ booking_id: string; host_id: string }[]> {
  const database = await openFixture(databaseUrl);
  return (await database.prepare('SELECT booking_id, host_id FROM notices').all()) as unknown as {
    booking_id: string;
    host_id: string;
  }[];
}

/** The message notice rows in the database, read directly. */
async function messageNoticeRows(): Promise<{ account_id: string; conversation_id: string }[]> {
  const database = await openFixture(databaseUrl);
  return (await database
    .prepare('SELECT account_id, conversation_id FROM message_notices ORDER BY created_at, id')
    .all()) as unknown as { account_id: string; conversation_id: string }[];
}

/** Waits until `condition` holds, polling, or fails after `timeoutMs`. */
async function until(condition: () => boolean | Promise<boolean>, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) {
      throw new Error('the condition did not come true in time');
    }
    await new Promise(resolve => setTimeout(resolve, 25));
  }
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('reading the notice preferences', () => {
  it('answers every kind of notice on for a new account', async () => {
    const app = await start();
    const owner = await host(app);

    const response = await send(app, 'GET', '/accounts/me/notices', undefined, owner.token);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(ALL_ON);
  });

  it('is refused (401) to a request that is signed out, both to read and to change', async () => {
    const app = await start();

    expect((await send(app, 'GET', '/accounts/me/notices')).status).toBe(401);
    expect((await send(app, 'PUT', '/accounts/me/notices', { message: false })).status).toBe(401);
  });

  it("is each account's own: one account turning a kind off leaves the others on", async () => {
    const app = await start();
    const owner = await host(app);
    const other = await account(app, 'other@example.com', ['traveller']);

    expect((await send(app, 'PUT', '/accounts/me/notices', { message: false }, owner.token)).status).toBe(200);

    expect(await (await send(app, 'GET', '/accounts/me/notices', undefined, other.token)).json()).toEqual(ALL_ON);
  });
});

describe('changing the notice preferences', () => {
  it('turns a kind off, and the kinds it does not name keep their value', async () => {
    const app = await start();
    const owner = await host(app);

    const changed = await send(app, 'PUT', '/accounts/me/notices', { message: false }, owner.token);
    expect(changed.status).toBe(200);
    expect(await changed.json()).toEqual({ ...ALL_ON, message: false });

    const later = await send(app, 'PUT', '/accounts/me/notices', { 'booking-requested': false }, owner.token);
    expect(await later.json()).toEqual({ ...ALL_ON, message: false, 'booking-requested': false });
    expect(await (await send(app, 'GET', '/accounts/me/notices', undefined, owner.token)).json()).toEqual({
      ...ALL_ON,
      message: false,
      'booking-requested': false,
    });
  });

  it('turns a kind on again', async () => {
    const app = await start();
    const owner = await host(app);
    await send(app, 'PUT', '/accounts/me/notices', { message: false }, owner.token);

    const changed = await send(app, 'PUT', '/accounts/me/notices', { message: true }, owner.token);

    expect(await changed.json()).toEqual(ALL_ON);
  });

  it('refuses turning booking-cancelled off, and changes nothing, not even the other kinds it names', async () => {
    const app = await start();
    const traveller1 = await traveller(app);

    const refused = await send(
      app,
      'PUT',
      '/accounts/me/notices',
      { message: false, 'booking-cancelled': false },
      traveller1.token,
    );

    expect(refused.status).toBe(422);
    expect(await (await send(app, 'GET', '/accounts/me/notices', undefined, traveller1.token)).json()).toEqual(ALL_ON);
  });

  it('refuses turning email-verification off, and changes nothing', async () => {
    const app = await start();
    const owner = await host(app);

    const refused = await send(
      app,
      'PUT',
      '/accounts/me/notices',
      { 'booking-confirmed': false, 'email-verification': false },
      owner.token,
    );

    expect(refused.status).toBe(422);
    expect(await (await send(app, 'GET', '/accounts/me/notices', undefined, owner.token)).json()).toEqual(ALL_ON);
  });

  it('accepts naming an always-on kind as on, and it stays on', async () => {
    const app = await start();
    const owner = await host(app);

    const changed = await send(
      app,
      'PUT',
      '/accounts/me/notices',
      { 'booking-cancelled': true, 'email-verification': true },
      owner.token,
    );

    expect(changed.status).toBe(200);
    expect(await changed.json()).toEqual(ALL_ON);
  });

  it('refuses a kind that does not exist, and changes nothing', async () => {
    const app = await start();
    const owner = await host(app);

    const refused = await send(app, 'PUT', '/accounts/me/notices', { message: false, sms: false }, owner.token);

    expect(refused.status).toBe(422);
    expect(await (await send(app, 'GET', '/accounts/me/notices', undefined, owner.token)).json()).toEqual(ALL_ON);
  });

  it('refuses a value that is not a boolean, and changes nothing', async () => {
    const app = await start();
    const owner = await host(app);

    for (const value of ['false', 0, null, 1]) {
      const refused = await send(
        app,
        'PUT',
        '/accounts/me/notices',
        { 'booking-confirmed': false, message: value },
        owner.token,
      );
      expect(refused.status).toBe(422);
    }
    expect(await (await send(app, 'GET', '/accounts/me/notices', undefined, owner.token)).json()).toEqual(ALL_ON);
  });

  it('refuses a change that is not an object of kinds', async () => {
    const app = await start();
    const owner = await host(app);

    const refused = await send(app, 'PUT', '/accounts/me/notices', [{ message: false }], owner.token);

    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.status).toBeLessThan(500);
    expect(await (await send(app, 'GET', '/accounts/me/notices', undefined, owner.token)).json()).toEqual(ALL_ON);
  });
});

describe('a notice of a kind turned off', () => {
  it('is not sent to the host of a booking made at once, and the booking is still made', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start(service.url);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    expect((await send(app, 'PUT', '/accounts/me/notices', { 'booking-confirmed': false }, owner.token)).status).toBe(
      200,
    );

    await bookingOf(app, guest, listingId);

    await pause(200);
    expect(service.arrivals).toEqual([]);
    expect(await bookingNoticeRows()).toEqual([]);
  });

  it('is not sent to the host of a request either, and the request still waits for the host', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start(service.url);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    expect((await send(app, 'PUT', '/accounts/me/notices', { 'booking-requested': false }, owner.token)).status).toBe(
      200,
    );
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, owner.token)).status,
    ).toBe(200);

    await bookingOf(app, guest, listingId);

    await pause(200);
    expect(service.arrivals).toEqual([]);
    expect(await bookingNoticeRows()).toEqual([]);
  });

  it('sends only the notices that arise after the kind is turned on again', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start(service.url);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await send(app, 'PUT', '/accounts/me/notices', { 'booking-confirmed': false }, owner.token);
    await bookingOf(app, guest, listingId);
    await pause(100);
    expect(service.arrivals).toEqual([]);

    await send(app, 'PUT', '/accounts/me/notices', { 'booking-confirmed': true }, owner.token);
    const bookingId = await bookingOf(app, guest, listingId, 20);

    await until(() => service.arrivals.length === 1);
    expect(service.arrivals[0].body).toMatchObject({ kind: 'booking-confirmed', hostId: owner.id, bookingId });
    await pause(100);
    expect(service.arrivals).toHaveLength(1);
    expect((await bookingNoticeRows()).map(row => row.booking_id)).toEqual([bookingId]);
  });

  it('is not sent to an account for a message, and the next message after it is turned on is sent as if none were before', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start(service.url);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    // The traveller writes first, so the host is told of the conversation; that notice is sent.
    const conversationId = await startConversation(app, guest, listingId);
    await until(() => service.arrivals.length === 1);
    expect(service.arrivals[0].body).toMatchObject({ kind: 'message', accountId: owner.id, conversationId });

    // The host has messages turned off, and the host writes: the traveller is told nothing, and nothing is recorded for them.
    expect((await send(app, 'PUT', '/accounts/me/notices', { message: false }, guest.token)).status).toBe(200);
    await write(app, owner, conversationId, 'Are you there?');
    await write(app, owner, conversationId, 'Hello again?');
    await pause(100);
    expect(service.arrivals).toHaveLength(1);
    expect((await messageNoticeRows()).filter(row => row.account_id === guest.id)).toEqual([]);

    // Turned on again: the next message is sent, though the two before it were not, and the window counts only notices sent.
    expect((await send(app, 'PUT', '/accounts/me/notices', { message: true }, guest.token)).status).toBe(200);
    await write(app, owner, conversationId, 'Back on?');
    await until(() => service.arrivals.length === 2);
    expect(service.arrivals[1].body).toMatchObject({ kind: 'message', accountId: guest.id, conversationId });
    expect((await messageNoticeRows()).filter(row => row.account_id === guest.id)).toHaveLength(1);
  });
});
