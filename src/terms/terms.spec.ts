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

interface Account {
  id: string;
  email: string;
  token: string;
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

/** The date `days` after the machine's today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

/** A server on the database, with `ADMIN` as an administrator. */
async function start(): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    jobsIntervalSeconds: 60,
    adminEmails: ADMIN,
  });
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

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  return { id, email, token: ((await signedIn.json()) as { token: string }).token };
}

// The administrator of each server, made once: its email is an administrator's whatever its roles.
const administrators = new WeakMap<Application, Promise<Account>>();
function admin(app: Application): Promise<Account> {
  let found = administrators.get(app);
  if (found === undefined) {
    found = account(app, ADMIN, ['traveller']);
    administrators.set(app, found);
  }
  return found;
}
const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);
const traveller = (app: Application, email = 'guest@example.com') => account(app, email, ['traveller']);

/** Publishes a version as the administrator, checked to be published. */
async function publishTerms(app: Application, version: string, text = `Terms ${version}`) {
  const response = await send(app, 'POST', '/admin/terms', { version, text }, (await admin(app)).token);
  expect(response.status).toBe(201);
  return (await response.json()) as { version: string; text: string; publishedAt: string };
}

/** A draft listing of the host, with its house rules set. Answers its id. */
async function draft(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'PUT', `/listings/${id}/house-rules`, HOUSE_RULES, owner.token)).status).toBe(200);
  return id;
}

/** Publishes a listing as its owner, checked to be published (200). */
async function publishListing(app: Application, owner: Account, id: string) {
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
}

/** A quote for three nights from `fromDay`, then the booking of it. Answers the booking's response; the quote must be given. */
async function book(app: Application, guest: Account, listingId: string, fromDay: number) {
  const quoted = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(fromDay), checkOut: daysFromToday(fromDay + 3), guests: 2 },
    guest.token,
  );
  expect(quoted.status).toBe(201);
  const quoteId = ((await quoted.json()) as { id: string }).id;
  return send(app, 'POST', '/bookings', { quoteId }, guest.token);
}

/** The booking of the stay, checked to be made (201). Answers its id. */
async function bookedId(app: Application, guest: Account, listingId: string, fromDay: number): Promise<string> {
  const booked = await book(app, guest, listingId, fromDay);
  expect(booked.status).toBe(201);
  return ((await booked.json()) as { id: string }).id;
}

async function accept(app: Application, who: Account, version: string) {
  const response = await send(app, 'POST', '/accounts/me/terms/accept', { version }, who.token);
  expect(response.status).toBe(200);
}

describe('the terms of OpenStay (request 98)', () => {
  it('is published by an administrator only: signed out is 401, any other account 403, before the body is read', async () => {
    const app = await start();
    const guest = await traveller(app);
    const body = { version: '1.0', text: 'Terms' };
    expect((await send(app, 'POST', '/admin/terms', body)).status).toBe(401);
    expect((await send(app, 'POST', '/admin/terms', {}, guest.token)).status).toBe(403);
    expect((await send(app, 'POST', '/admin/terms', body, guest.token)).status).toBe(403);
    expect((await send(app, 'POST', '/admin/terms', body, (await admin(app)).token)).status).toBe(201);
  });

  it('reads the current version, and any version by its name, to anyone, signed in or not; 404 while none is published', async () => {
    const app = await start();
    expect((await send(app, 'GET', '/terms')).status).toBe(404);
    expect((await send(app, 'GET', '/terms/1.0')).status).toBe(404);

    const published = await publishTerms(app, '1.0', 'The first terms');
    expect(published).toEqual({ version: '1.0', text: 'The first terms', publishedAt: expect.any(String) });

    const current = await send(app, 'GET', '/terms');
    expect(current.status).toBe(200);
    expect(await current.json()).toEqual(published);
    const byName = await send(app, 'GET', '/terms/1.0', undefined, (await traveller(app)).token);
    expect(byName.status).toBe(200);
    expect(await byName.json()).toEqual(published);
    expect((await send(app, 'GET', '/terms/9.9')).status).toBe(404);
  });

  it('refuses a version already published (409), writing nothing, and a name or a text that is not valid (422)', async () => {
    const app = await start();
    const administrator = (await admin(app)).token;
    await publishTerms(app, '1.0', 'Original');

    const again = await send(app, 'POST', '/admin/terms', { version: '1.0', text: 'Changed' }, administrator);
    expect(again.status).toBe(409);
    expect(await (await send(app, 'GET', '/terms/1.0')).json()).toMatchObject({ text: 'Original' });

    const badName = (version: string) => send(app, 'POST', '/admin/terms', { version, text: 'x' }, administrator);
    expect((await badName('')).status).toBe(422);
    expect((await badName('1 0')).status).toBe(422);
    expect((await badName('v'.repeat(21))).status).toBe(422);
    expect((await badName('a_b')).status).toBe(422);

    const badText = (text: string) => send(app, 'POST', '/admin/terms', { version: '2.0', text }, administrator);
    expect((await badText('')).status).toBe(422);
    expect((await badText('t'.repeat(100_001))).status).toBe(422);
    expect((await badText('t'.repeat(100_000))).status).toBe(201);
  });

  it('keeps the version published last as the current one, and every version as it was published', async () => {
    const app = await start();
    await publishTerms(app, '1.0', 'First');
    await publishTerms(app, '1.1', 'Second');
    expect(await (await send(app, 'GET', '/terms')).json()).toMatchObject({ version: '1.1', text: 'Second' });
    expect(await (await send(app, 'GET', '/terms/1.0')).json()).toMatchObject({ version: '1.0', text: 'First' });
  });

  it('lets an account accept the current version, and shows the one it accepted last; any other version, or none, is refused (409)', async () => {
    const app = await start();
    const guest = await traveller(app);
    const accepting = (version: string, token?: string) =>
      send(app, 'POST', '/accounts/me/terms/accept', { version }, token ?? guest.token);

    expect((await accepting('1.0')).status).toBe(409);
    expect((await send(app, 'GET', '/accounts/me', undefined, guest.token)).status).toBe(200);
    expect(await (await send(app, 'GET', '/accounts/me', undefined, guest.token)).json()).toMatchObject({
      termsAccepted: null,
    });

    await publishTerms(app, '1.0');
    expect((await accepting('1.0', 'not-a-token')).status).toBe(401);
    expect((await accepting('nope')).status).toBe(409);
    expect((await accepting('1.0')).status).toBe(200);
    expect(await (await send(app, 'GET', '/accounts/me', undefined, guest.token)).json()).toMatchObject({
      termsAccepted: '1.0',
    });

    await publishTerms(app, '2.0');
    expect((await accepting('1.0')).status).toBe(409);
    expect(await (await send(app, 'GET', '/accounts/me', undefined, guest.token)).json()).toMatchObject({
      termsAccepted: '1.0',
    });
    expect((await accepting('2.0')).status).toBe(200);
    expect(await (await send(app, 'GET', '/accounts/me', undefined, guest.token)).json()).toMatchObject({
      termsAccepted: '2.0',
    });
  });

  it('needs the current version accepted to book, and each booking keeps the version its traveller had accepted', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await draft(app, owner);
    await publishListing(app, owner, listingId);

    // No version exists yet: the booking is made, and shows no version.
    const before = await bookedId(app, guest, listingId, 1);

    await publishTerms(app, '1.0');
    const quoted = await send(
      app,
      'POST',
      '/quotes',
      { listingId, checkIn: daysFromToday(5), checkOut: daysFromToday(8), guests: 2 },
      guest.token,
    );
    expect(quoted.status).toBe(201);
    const refused = await send(
      app,
      'POST',
      '/bookings',
      { quoteId: ((await quoted.json()) as { id: string }).id },
      guest.token,
    );
    expect(refused.status).toBe(403);

    await accept(app, guest, '1.0');
    const second = await bookedId(app, guest, listingId, 5);

    await publishTerms(app, '2.0');
    expect((await book(app, guest, listingId, 9)).status).toBe(403);
    await accept(app, guest, '2.0');
    const third = await bookedId(app, guest, listingId, 9);

    const read = async (id: string) =>
      (await (await send(app, 'GET', `/bookings/${id}`, undefined, guest.token)).json()) as {
        termsVersion: string | null;
      };
    expect((await read(before)).termsVersion).toBeNull();
    expect((await read(second)).termsVersion).toBe('1.0');
    expect((await read(third)).termsVersion).toBe('2.0');
  });

  it('answers a booking sent again with its key the booking it made, even after a new version is published', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await draft(app, owner);
    await publishListing(app, owner, listingId);
    await publishTerms(app, '1.0');
    await accept(app, guest, '1.0');
    const quoted = await send(
      app,
      'POST',
      '/quotes',
      { listingId, checkIn: daysFromToday(1), checkOut: daysFromToday(4), guests: 2 },
      guest.token,
    );
    const quoteId = ((await quoted.json()) as { id: string }).id;
    const keyed = () =>
      fetch(`${app.address}/${app.apiPrefix}/bookings`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${guest.token}`,
          'idempotency-key': 'k-1',
        },
        body: JSON.stringify({ quoteId }),
      });

    const first = await keyed();
    expect(first.status).toBe(201);
    const id = ((await first.json()) as { id: string }).id;
    await publishTerms(app, '2.0');
    const retried = await keyed();
    expect(retried.status).toBe(200);
    expect(await retried.json()).toEqual({ id });
  });

  it('needs the current version accepted to publish a listing, as its host or as a manager of its organisation', async () => {
    const app = await start();
    const owner = await host(app);
    const manager = await host(app, 'manager@example.com');
    const organisation = await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, owner.token);
    const organisationId = ((await organisation.json()) as { id: string }).id;
    expect(
      (
        await send(
          app,
          'POST',
          `/organisations/${organisationId}/members`,
          { email: manager.email, role: 'manager' },
          owner.token,
        )
      ).status,
    ).toBe(201);

    const own = await draft(app, owner);
    const shared = await draft(app, owner);
    expect(
      (await send(app, 'POST', `/listings/${shared}/move-to-organisation`, { organisationId }, owner.token)).status,
    ).toBe(200);

    await publishTerms(app, '1.0');
    expect((await send(app, 'POST', `/listings/${own}/publish`, undefined, owner.token)).status).toBe(403);
    expect((await send(app, 'POST', `/listings/${shared}/publish`, undefined, manager.token)).status).toBe(403);

    await accept(app, owner, '1.0');
    expect((await send(app, 'POST', `/listings/${own}/publish`, undefined, owner.token)).status).toBe(200);
    expect((await send(app, 'POST', `/listings/${shared}/publish`, undefined, manager.token)).status).toBe(403);

    await accept(app, manager, '1.0');
    expect((await send(app, 'POST', `/listings/${shared}/publish`, undefined, manager.token)).status).toBe(200);
  });

  it('leaves a listing published before a new version published, and does not refuse a quote or a cancellation for a traveller who has not accepted it', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await draft(app, owner);
    await publishListing(app, owner, listingId);
    await publishTerms(app, '1.0');
    await accept(app, guest, '1.0');
    const bookingId = await bookedId(app, guest, listingId, 1);

    await publishTerms(app, '2.0');
    expect(
      (
        await send(
          app,
          'POST',
          '/quotes',
          { listingId, checkIn: daysFromToday(10), checkOut: daysFromToday(12), guests: 2 },
          guest.token,
        )
      ).status,
    ).toBe(201);
    expect((await send(app, 'POST', `/bookings/${bookingId}/cancel`, undefined, guest.token)).status).toBe(200);
    expect(await (await send(app, 'GET', '/listings/' + listingId)).json()).toMatchObject({ status: 'published' });
    // The host has not accepted 2.0, and its listing is still found and booked by a traveller who has.
    await accept(app, guest, '2.0');
    expect((await book(app, guest, listingId, 20)).status).toBe(201);
  });

  it('writes an audit entry for each version published: who, when, the version as its subject, no note, the oldest first', async () => {
    const app = await start();
    const administrator = await admin(app);
    await publishTerms(app, '1.0');
    await publishTerms(app, '2.0');
    const duplicate = await send(app, 'POST', '/admin/terms', { version: '1.0', text: 'Again' }, administrator.token);
    expect(duplicate.status).toBe(409);

    const entriesOf = async (subjectId: string) => {
      const response = await send(app, 'GET', `/admin/audit?subjectId=${subjectId}`, undefined, administrator.token);
      expect(response.status).toBe(200);
      return (await response.json()) as Array<{
        id: string;
        at: string;
        adminId: string;
        action: string;
        subjectId: string;
        note: string | null;
      }>;
    };
    const first = await entriesOf('1.0');
    expect(first).toEqual([
      {
        id: expect.any(String),
        at: expect.any(String),
        adminId: administrator.id,
        action: 'terms-published',
        subjectId: '1.0',
        note: null,
      },
    ]);
    expect(await entriesOf('2.0')).toHaveLength(1);
    expect(await entriesOf('9.9')).toEqual([]);
  });
});
