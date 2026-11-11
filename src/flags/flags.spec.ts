import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const ADMIN = 'admin@example.com';
const DAY_MS = 86_400_000;
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};
const HOUSE_RULES = { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };
const MESSAGE = 'Is the flat free for a week in May?';

interface Account {
  id: string;
  email: string;
  token: string;
}

interface Flag {
  id: string;
  accountId: string;
  kind: string;
  at: string;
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

/** A server on the database, with administrators `ADMIN` and OpenStay's clock moved `offsetDays` days from the machine's. */
async function startAt(offsetDays: number): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    jobsIntervalSeconds: 60,
    clockOffsetDays: offsetDays,
    adminEmails: ADMIN,
  });
  await app.start(0);
  started.push(app);
  return app;
}

/** Stops the server and starts it again on the same database, with the clock moved to `offsetDays`. */
async function moveClock(app: Application, offsetDays: number) {
  started.splice(started.indexOf(app), 1);
  await app.stop();
  return startAt(offsetDays);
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

/** The date `days` after the machine's today, as `YYYY-MM-DD` in UTC. */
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

const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);
const traveller = (app: Application, email = 'guest@example.com') => account(app, email, ['traveller']);

/** A published listing of the owner. */
async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'PUT', `/listings/${id}/house-rules`, HOUSE_RULES, owner.token)).status).toBe(200);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** A host with one published listing of its own. */
async function hostWithListing(app: Application, email: string): Promise<{ owner: Account; listingId: string }> {
  const owner = await host(app, email);
  return { owner, listingId: await published(app, owner) };
}

/** Books a three-night stay of the listing, starting `from` days after today, and answers the booking's id. */
async function booking(app: Application, guest: Account, listingId: string, from: number): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(from + 3), guests: 2 },
    guest.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const booked = await send(app, 'POST', '/bookings', { quoteId }, guest.token);
  expect(booked.status).toBe(201);
  return ((await booked.json()) as { id: string }).id;
}

/** `count` bookings of the guest, one every four days from `from`, so that no two of them share a night. */
async function bookings(
  app: Application,
  guest: Account,
  listingId: string,
  count: number,
  from = 10,
): Promise<string[]> {
  const ids: string[] = [];
  for (let k = 0; k < count; k++) {
    ids.push(await booking(app, guest, listingId, from + 4 * k));
  }
  return ids;
}

/** Cancels a booking as `canceller`, and answers the status the request got. */
async function cancel(app: Application, id: string, canceller: Account): Promise<number> {
  return (await send(app, 'POST', `/bookings/${id}/cancel`, undefined, canceller.token)).status;
}

/** Starts a conversation with the host of a listing, as `guest`, with its first message. Answers the conversation's id. */
async function startConversation(app: Application, guest: Account, listingId: string, text: string): Promise<string> {
  const started = await send(app, 'POST', '/conversations', { listingId, text }, guest.token);
  expect(started.status).toBe(201);
  return ((await started.json()) as { id: string }).id;
}

/** The flags as an administrator reads them. */
async function flagsOf(app: Application, administrator: Account): Promise<Flag[]> {
  const response = await send(app, 'GET', '/admin/flags', undefined, administrator.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Flag[];
}

describe('suspicious accounts: many cancellations', () => {
  it('flags a traveller at the fourth booking it cancels in 24 hours, and no more that day', async () => {
    const app = await startAt(0);
    const administrator = await account(app, ADMIN, ['traveller']);
    const owner = await host(app);
    const guest = await traveller(app);
    const ids = await bookings(app, guest, await published(app, owner), 6);

    for (const id of ids.slice(0, 3)) {
      expect(await cancel(app, id, guest)).toBe(200);
    }
    expect(await flagsOf(app, administrator)).toEqual([]);

    expect(await cancel(app, ids[3], guest)).toBe(200);
    const flags = await flagsOf(app, administrator);
    expect(flags.map(flag => [flag.accountId, flag.kind])).toEqual([[guest.id, 'many-cancellations']]);

    // A fifth and a sixth cancellation the same day add no flag.
    expect(await cancel(app, ids[4], guest)).toBe(200);
    expect(await cancel(app, ids[5], guest)).toBe(200);
    expect(await flagsOf(app, administrator)).toHaveLength(1);
  });

  it('flags the same behaviour the next day with a new flag, and dates it by the clock', async () => {
    const app = await startAt(0);
    const administrator = await account(app, ADMIN, ['traveller']);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    for (const id of await bookings(app, guest, listingId, 4)) {
      expect(await cancel(app, id, guest)).toBe(200);
    }
    const later = await moveClock(app, 1);
    for (const id of await bookings(later, guest, listingId, 4)) {
      expect(await cancel(later, id, guest)).toBe(200);
    }

    const flags = await flagsOf(later, administrator);
    expect(flags.map(flag => [flag.accountId, flag.kind, flag.at.slice(0, 10)])).toEqual([
      [guest.id, 'many-cancellations', daysFromToday(1)],
      [guest.id, 'many-cancellations', daysFromToday(0)],
    ]);
  });

  it('counts only the 24 hours up to each cancellation: cancellations a day apart do not add up', async () => {
    const app = await startAt(0);
    const administrator = await account(app, ADMIN, ['traveller']);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    for (const id of await bookings(app, guest, listingId, 3)) {
      expect(await cancel(app, id, guest)).toBe(200);
    }

    const later = await moveClock(app, 1);
    for (const id of await bookings(later, guest, listingId, 3)) {
      expect(await cancel(later, id, guest)).toBe(200);
    }
    expect(await flagsOf(later, administrator)).toEqual([]);

    const fourth = (await bookings(later, guest, listingId, 1, 40))[0];
    expect(await cancel(later, fourth, guest)).toBe(200);
    expect(await flagsOf(later, administrator)).toHaveLength(1);
  });

  it('counts only the cancellations the traveller made as traveller', async () => {
    const app = await startAt(0);
    const administrator = await account(app, ADMIN, ['traveller']);
    const owner = await host(app);
    const guest = await traveller(app);
    const ids = await bookings(app, guest, await published(app, owner), 7);

    for (const id of ids.slice(0, 4)) {
      expect(await cancel(app, id, owner)).toBe(200);
    }
    for (const id of ids.slice(4, 7)) {
      expect(await cancel(app, id, guest)).toBe(200);
    }
    expect(await flagsOf(app, administrator)).toEqual([]);
  });

  it('gives one flag when two servers take the cancellations at the same moment', async () => {
    const first = await startAt(0);
    const second = await startAt(0);
    const administrator = await account(first, ADMIN, ['traveller']);
    const owner = await host(first);
    const guest = await traveller(first);
    const ids = await bookings(first, guest, await published(first, owner), 6);

    const statuses = await Promise.all(ids.map((id, k) => cancel(k % 2 === 0 ? first : second, id, guest)));
    expect(statuses).toEqual(ids.map(() => 200));
    const flags = await flagsOf(second, administrator);
    expect(flags.map(flag => [flag.accountId, flag.kind])).toEqual([[guest.id, 'many-cancellations']]);
  });

  it('leaves the flagged account free to sign in, book and write as before', async () => {
    const app = await startAt(0);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    for (const id of await bookings(app, guest, listingId, 4)) {
      expect(await cancel(app, id, guest)).toBe(200);
    }

    const signedIn = await send(app, 'POST', '/accounts/login', { email: guest.email, password: PASSWORD });
    expect(signedIn.status).toBe(200);
    const token = ((await signedIn.json()) as { token: string }).token;
    const quote = await send(
      app,
      'POST',
      '/quotes',
      { listingId, checkIn: daysFromToday(60), checkOut: daysFromToday(63), guests: 2 },
      token,
    );
    expect(quote.status).toBe(201);
    const quoteId = ((await quote.json()) as { id: string }).id;
    expect((await send(app, 'POST', '/bookings', { quoteId }, token)).status).toBe(201);
    const started = await send(app, 'POST', '/conversations', { listingId, text: MESSAGE }, token);
    expect(started.status).toBe(201);
  });
});

describe('suspicious accounts: the same message', () => {
  it('flags a traveller at the sixth host it starts a conversation with the same message, in an hour', async () => {
    const app = await startAt(0);
    const administrator = await account(app, ADMIN, ['traveller']);
    const guest = await traveller(app);
    const listings: string[] = [];
    for (let k = 0; k < 7; k++) {
      listings.push((await hostWithListing(app, `host${k}@example.com`)).listingId);
    }

    for (const listingId of listings.slice(0, 5)) {
      await startConversation(app, guest, listingId, MESSAGE);
    }
    expect(await flagsOf(app, administrator)).toEqual([]);

    await startConversation(app, guest, listings[5], MESSAGE);
    const flags = await flagsOf(app, administrator);
    expect(flags.map(flag => [flag.accountId, flag.kind])).toEqual([[guest.id, 'same-message']]);

    // The seventh host the same day adds no flag.
    await startConversation(app, guest, listings[6], MESSAGE);
    expect(await flagsOf(app, administrator)).toHaveLength(1);
  });

  it('counts the two listings of one host as one host', async () => {
    const app = await startAt(0);
    const administrator = await account(app, ADMIN, ['traveller']);
    const guest = await traveller(app);
    const owner = await host(app, 'two-listings@example.com');
    const first = await published(app, owner);
    const second = await published(app, owner);
    await startConversation(app, guest, first, MESSAGE);
    await startConversation(app, guest, second, MESSAGE);
    for (let k = 0; k < 4; k++) {
      await startConversation(app, guest, (await hostWithListing(app, `other${k}@example.com`)).listingId, MESSAGE);
    }
    // Six listings of five hosts so far: no flag.
    expect(await flagsOf(app, administrator)).toEqual([]);

    await startConversation(app, guest, (await hostWithListing(app, 'sixth@example.com')).listingId, MESSAGE);
    expect(await flagsOf(app, administrator)).toHaveLength(1);
  });

  it('counts the first message of a conversation only, not one written in a conversation that exists', async () => {
    const app = await startAt(0);
    const administrator = await account(app, ADMIN, ['traveller']);
    const guest = await traveller(app);
    for (let k = 0; k < 5; k++) {
      await startConversation(app, guest, (await hostWithListing(app, `same${k}@example.com`)).listingId, MESSAGE);
    }
    const otherText = await startConversation(
      app,
      guest,
      (await hostWithListing(app, 'other-text@example.com')).listingId,
      'Do you accept pets?',
    );
    const wrote = await send(app, 'POST', `/conversations/${otherText}/messages`, { text: MESSAGE }, guest.token);
    expect(wrote.status).toBe(201);
    // Five hosts of the message as a first message, and one follow-up with it: no flag.
    expect(await flagsOf(app, administrator)).toEqual([]);
  });

  it('counts the exact text only', async () => {
    const app = await startAt(0);
    const administrator = await account(app, ADMIN, ['traveller']);
    const guest = await traveller(app);
    for (let k = 0; k < 5; k++) {
      await startConversation(app, guest, (await hostWithListing(app, `exact${k}@example.com`)).listingId, MESSAGE);
    }
    await startConversation(
      app,
      guest,
      (await hostWithListing(app, 'lower@example.com')).listingId,
      MESSAGE.toLowerCase(),
    );
    await startConversation(app, guest, (await hostWithListing(app, 'space@example.com')).listingId, `${MESSAGE} `);
    expect(await flagsOf(app, administrator)).toEqual([]);

    await startConversation(app, guest, (await hostWithListing(app, 'exact@example.com')).listingId, MESSAGE);
    expect(await flagsOf(app, administrator)).toHaveLength(1);
  });

  it('counts the hour up to each first message: hosts a day apart do not add up', async () => {
    const app = await startAt(0);
    const administrator = await account(app, ADMIN, ['traveller']);
    const guest = await traveller(app);
    for (let k = 0; k < 5; k++) {
      await startConversation(app, guest, (await hostWithListing(app, `early${k}@example.com`)).listingId, MESSAGE);
    }

    const later = await moveClock(app, 1);
    const laterGuest = await traveller(later, 'later-guest@example.com');
    for (let k = 0; k < 5; k++) {
      await startConversation(
        later,
        laterGuest,
        (await hostWithListing(later, `late${k}@example.com`)).listingId,
        MESSAGE,
      );
    }
    expect(await flagsOf(later, administrator)).toEqual([]);

    await startConversation(later, laterGuest, (await hostWithListing(later, 'late5@example.com')).listingId, MESSAGE);
    expect(await flagsOf(later, administrator)).toHaveLength(1);
  });

  it('gives one flag when two servers start conversations with the same message at the same moment', async () => {
    const first = await startAt(0);
    const second = await startAt(0);
    const administrator = await account(first, ADMIN, ['traveller']);
    const guest = await traveller(first);
    const listings: string[] = [];
    for (let k = 0; k < 6; k++) {
      listings.push((await hostWithListing(first, `race${k}@example.com`)).listingId);
    }

    const statuses = await Promise.all(
      listings.map((listingId, k) =>
        send(k % 2 === 0 ? first : second, 'POST', '/conversations', { listingId, text: MESSAGE }, guest.token).then(
          response => response.status,
        ),
      ),
    );
    expect(statuses).toEqual(listings.map(() => 201));
    const flags = await flagsOf(second, administrator);
    expect(flags.map(flag => [flag.accountId, flag.kind])).toEqual([[guest.id, 'same-message']]);
  });
});

describe('suspicious accounts: the administrators’ list', () => {
  it('is read by administrators alone, the newest first, with the four fields of a flag', async () => {
    const app = await startAt(0);
    const administrator = await account(app, ADMIN, ['traveller']);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    for (const id of await bookings(app, guest, listingId, 4)) {
      expect(await cancel(app, id, guest)).toBe(200);
    }
    const later = await moveClock(app, 1);
    for (const id of await bookings(later, guest, listingId, 4)) {
      expect(await cancel(later, id, guest)).toBe(200);
    }

    expect((await send(later, 'GET', '/admin/flags')).status).toBe(401);
    expect((await send(later, 'GET', '/admin/flags', undefined, guest.token)).status).toBe(403);
    expect((await send(later, 'GET', '/admin/flags', undefined, owner.token)).status).toBe(403);

    const first = await flagsOf(later, administrator);
    expect(first).toHaveLength(2);
    for (const flag of first) {
      expect(Object.keys(flag).sort()).toEqual(['accountId', 'at', 'id', 'kind']);
    }
    expect(first[0].at > first[1].at).toBe(true);
    // A read stores nothing: the same list again.
    expect(await flagsOf(later, administrator)).toEqual(first);
  });

  it('is empty when nothing is flagged', async () => {
    const app = await startAt(0);
    const administrator = await account(app, ADMIN, ['traveller']);
    expect(await flagsOf(app, administrator)).toEqual([]);
  });
});
