import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * An account's notifications, over HTTP: the notices owed to it, newest first, worded in its language with the page where it acts,
 * each new until the account reads up to it. A message is not listed (the messages have their own inbox). An account marks only its
 * own notifications, and a mark never makes a later one new again.
 */

type Notification = {
  id: string;
  kind: string;
  title: string;
  body: string;
  url: string;
  at: string | null;
  unread: boolean;
  bookingId: string | null;
  listingId: string | null;
  listing: { id: string; title: string; photo: string | null } | null;
  person: { name: string; role: 'traveller' | 'host' } | null;
};
type Notifications = { unread: number; notifications: Notification[] };

let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  app = await createApplication({ mailFrom: 'Akoste <akoste@exostic.test>', mailer: async () => {} });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});

afterAll(async () => {
  await app.stop();
});

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: { id: string }; error?: string };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await sleep(5);
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

async function listing(token: string, mode?: 'request'): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      token,
    )
  ).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  if (mode) await command('PUT', `/listings/${id}/booking-mode`, { mode }, token);
  return id;
}

async function book(token: string, listingId: string, checkIn: string, checkOut: string) {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
  return command('POST', '/bookings', { quoteId }, token);
}

const mine = async (token: string) =>
  (await (await request('GET', '/accounts/me/notifications', undefined, token)).json()) as Notifications;

async function until(token: string, count: number): Promise<Notifications> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const answer = await mine(token);
    if (answer.notifications.length >= count && answer.notifications.every(each => each.at !== null)) return answer;
    await sleep(25);
  }
  throw new Error(`${count} notifications never came`);
}

describe('the notifications of an account', () => {
  it('answers 401 to a caller who is not signed in, on the list and on the mark', async () => {
    expect((await request('GET', '/accounts/me/notifications')).status).toBe(401);
    expect((await request('POST', '/accounts/me/notifications/read', { upTo: 'any' })).status).toBe(401);
  });

  it('lists what is owed to the account, newest first, new until it reads, and leaves the messages out', async () => {
    const host = await account('inbox-host@example.com', ['host']);
    const traveller = await account('inbox-traveller@example.com', ['traveller']);
    expect(await mine(host)).toEqual({ unread: 0, notifications: [] });

    const instant = await listing(host);
    const confirmed = (await book(traveller, instant, '2027-05-02', '2027-05-05')).result!.id;
    const onRequest = await listing(host, 'request');
    const requested = (await book(traveller, onRequest, '2027-06-02', '2027-06-05')).result!.id;
    await command('POST', '/conversations', { listingId: instant, text: 'Is parking free?' }, traveller);

    const listed = await until(host, 2);
    expect(listed.unread).toBe(2);
    expect(listed.notifications).toEqual([
      {
        id: expect.any(String),
        kind: 'booking-requested',
        title: 'Booking request',
        body: 'A traveller asks to book your place. Answer before the request expires.',
        url: `/en/request/#${requested}`,
        at: expect.any(String),
        unread: true,
        bookingId: requested,
        listingId: onRequest,
        listing: { id: onRequest, title: 'A place', photo: null },
        person: null,
      },
      {
        id: expect.any(String),
        kind: 'booking-confirmed',
        title: 'New booking – awaiting payment',
        body: expect.stringMatching(
          /^A stay was just booked at your place; it is not paid yet\. The traveller has until .+ \(.+\) to pay for it\.$/,
        ),
        url: `/en/host-bookings/?from=2027-05-02&to=2027-05-05#${confirmed}`,
        at: expect.any(String),
        unread: true,
        bookingId: confirmed,
        listingId: instant,
        listing: { id: instant, title: 'A place', photo: null },
        person: null,
      },
    ]);
    expect(listed.notifications.some(each => each.kind === 'message')).toBe(false);

    // The traveller hears of what became of the request; the host's notices are not theirs.
    await command('POST', `/bookings/${requested}/accept`, undefined, host);
    const travellers = await until(traveller, 1);
    expect(travellers.notifications.map(each => each.kind)).toEqual(['booking-accepted']);
    expect(travellers.notifications[0]).toMatchObject({ title: 'Request accepted', url: `/en/bookings/#${requested}` });
  }, 30_000);

  it('shows each notification with its listing and the other side of the stay, as each reads it, the names given later included', async () => {
    const host = await account('inbox-host-3@example.com', ['host']);
    const traveller = await account('inbox-traveller-3@example.com', ['traveller']);
    const onRequest = await listing(host, 'request');
    const requested = (await book(traveller, onRequest, '2027-09-02', '2027-09-05')).result!.id;
    const describe = (firstName: string, lastName: string, token: string) =>
      command(
        'PUT',
        '/accounts/me/passport',
        { firstName, lastName, presentation: '', languages: [], city: '' },
        token,
      );

    // Named after the notice was owed: the inbox reads the name when it is read.
    await describe('marie', 'dupont', traveller);
    await describe('Jo', '', host);
    expect((await until(host, 1)).notifications[0]).toMatchObject({
      kind: 'booking-requested',
      bookingId: requested,
      listing: { id: onRequest, title: 'A place', photo: null },
      person: { name: 'marie D.', role: 'traveller' },
    });

    await command('POST', `/bookings/${requested}/accept`, undefined, host);
    expect((await until(traveller, 1)).notifications[0]).toMatchObject({
      kind: 'booking-accepted',
      listingId: onRequest,
      listing: { id: onRequest, title: 'A place' },
      person: { name: 'Jo', role: 'host' },
    });
  }, 30_000);

  it('marks read up to a notification, only forward, and refuses one that is not the account’s', async () => {
    const host = await account('inbox-host-2@example.com', ['host']);
    const traveller = await account('inbox-traveller-2@example.com', ['traveller']);
    const stranger = await account('inbox-stranger@example.com', ['traveller']);
    const id = await listing(host);
    await book(traveller, id, '2027-07-02', '2027-07-05');
    await book(traveller, id, '2027-08-02', '2027-08-05');
    const [newest, older] = (await until(host, 2)).notifications;

    expect(await command('POST', '/accounts/me/notifications/read', { upTo: older.id }, host)).toMatchObject({
      status: 'SUCCESS',
    });
    let answer = await mine(host);
    expect(answer.unread).toBe(1);
    expect(answer.notifications.map(each => each.unread)).toEqual([true, false]);

    await command('POST', '/accounts/me/notifications/read', { upTo: newest.id }, host);
    await command('POST', '/accounts/me/notifications/read', { upTo: older.id }, host);
    answer = await mine(host);
    expect(answer.unread).toBe(0);
    expect(answer.notifications.map(each => each.unread)).toEqual([false, false]);

    expect(await command('POST', '/accounts/me/notifications/read', { upTo: newest.id }, stranger)).toMatchObject({
      status: 'ERROR',
      error: 'NotificationNotFound',
    });
    expect((await request('POST', '/accounts/me/notifications/read', {}, host)).status).toBe(400);
  }, 30_000);
});
