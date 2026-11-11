import { createHmac } from 'node:crypto';
import { createApplication, Application } from '../app';
import { FakeProvider, startFakeProvider } from '../payments/fake-provider';
import { Service, serviceAnswering } from '../testing/notification-service';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const ADMIN = 'admin@example.com';
const KEY = 'sk_test_key';
const SECRET = 'whsec_test_secret';
const DAY_MS = 86_400_000;
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'strict',
};
const ENVIRONMENT = ['PAYMENT_PROVIDER_URL', 'PAYMENT_PROVIDER_KEY', 'PAYMENT_WEBHOOK_SECRET', 'NOTIFY_URL'] as const;

interface Person {
  id: string;
  email: string;
  token: string;
}

let databaseUrl: string;
const started: Application[] = [];
const providers: FakeProvider[] = [];
const services: Service[] = [];
const saved: Record<string, string | undefined> = {};

beforeEach(async () => {
  databaseUrl = await testDatabase();
  for (const name of ENVIRONMENT) {
    saved[name] = process.env[name];
    delete process.env[name];
  }
});

afterEach(async () => {
  for (const app of started.splice(0)) await app.stop();
  for (const provider of providers.splice(0)) await provider.close();
  for (const service of services.splice(0)) await service.close();
  for (const name of ENVIRONMENT) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function until(check: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 8000;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('the condition did not hold in time');
    await pause(25);
  }
}

function daysFromToday(days: number, offset = 0): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + (days + offset) * DAY_MS).toISOString().slice(0, 10);
}

async function startApp(
  options: { provider?: FakeProvider; service?: Service; clockOffsetDays?: number } = {},
): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    adminEmails: ADMIN,
    jobsIntervalSeconds: 1,
    paymentTtlSeconds: 600,
    notifyUrl: options.service?.url,
    paymentProviderUrl: options.provider?.url,
    paymentProviderKey: options.provider ? KEY : undefined,
    paymentWebhookSecret: options.provider ? SECRET : undefined,
    clockOffsetDays: options.clockOffsetDays ?? 0,
  });
  await app.start(0);
  started.push(app);
  return app;
}

async function providerAt(): Promise<FakeProvider> {
  const provider = await startFakeProvider(KEY);
  providers.push(provider);
  return provider;
}

async function serviceAt(answer: (received: number) => 'accept' | 'refuse' | 'silent'): Promise<Service> {
  const service = await serviceAnswering(answer);
  services.push(service);
  return service;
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

interface Body {
  status: string;
  total: number;
  cancellation: { by: string; at: string; refundable: number };
  refund: { amount: number; status: string };
}

async function json<T = Body>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

async function person(app: Application, email: string, roles: string[]): Promise<Person> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = await json<{ id: string }>(signedUp);
  return { id, email, token: await signIn(app, email) };
}

async function signIn(app: Application, email: string): Promise<string> {
  const response = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(response.status).toBe(200);
  return (await json<{ token: string }>(response)).token;
}

async function published(app: Application, owner: Person): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const { id } = await json<{ id: string }>(created);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

async function quote(app: Application, guest: Person, listingId: string, from: number, to: number) {
  return send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    guest.token,
  );
}

async function book(app: Application, guest: Person, listingId: string, from = 10, to = 13): Promise<string> {
  const quoted = await quote(app, guest, listingId, from, to);
  expect(quoted.status).toBe(201);
  const booked = await send(
    app,
    'POST',
    '/bookings',
    { quoteId: (await json<{ id: string }>(quoted)).id },
    guest.token,
  );
  expect(booked.status).toBe(201);
  return (await json<{ id: string }>(booked)).id;
}

const suspend = (app: Application, by: Person, id: string, reason = 'cheats travellers') =>
  send(app, 'POST', `/admin/accounts/${id}/suspend`, { reason }, by.token);
const reinstate = (app: Application, by: Person, id: string, note = 'sorted out') =>
  send(app, 'POST', `/admin/accounts/${id}/reinstate`, { note }, by.token);
const booking = async (app: Application, id: string, viewer: Person) =>
  json(await send(app, 'GET', `/bookings/${id}`, undefined, viewer.token));
const searchIds = async (app: Application): Promise<string[]> =>
  (await json<{ id: string }[]>(await send(app, 'GET', '/listings?city=Lisbon'))).map(listing => listing.id);

describe('suspending an account', () => {
  it('is for administrators alone, with a reason or a note of 1 to 500 characters', async () => {
    const app = await startApp();
    const admin = await person(app, ADMIN, ['traveller']);
    const host = await person(app, 'host@example.com', ['host']);

    expect((await suspend(app, host, host.id)).status).toBe(403);
    expect((await reinstate(app, host, host.id)).status).toBe(403);
    expect((await send(app, 'GET', `/admin/accounts/${host.id}`, undefined, host.token)).status).toBe(403);
    expect((await send(app, 'POST', `/admin/accounts/${host.id}/suspend`, { reason: 'x' })).status).toBe(401);

    expect((await suspend(app, admin, host.id, '')).status).toBe(400);
    expect((await suspend(app, admin, host.id, 'x'.repeat(501))).status).toBe(400);
    expect((await send(app, 'POST', `/admin/accounts/${host.id}/suspend`, {}, admin.token)).status).toBe(400);
    expect((await suspend(app, admin, 'nobody')).status).toBe(404);
    expect((await json(await send(app, 'GET', `/admin/accounts/${host.id}`, undefined, admin.token))).status).toBe(
      'active',
    );

    expect((await suspend(app, admin, host.id, 'x'.repeat(500))).status).toBe(200);
    expect(await json(await send(app, 'GET', `/admin/accounts/${host.id}`, undefined, admin.token))).toEqual({
      id: host.id,
      email: host.email,
      roles: ['host'],
      status: 'suspended',
    });
    expect((await reinstate(app, admin, host.id, '')).status).toBe(400);
    expect((await reinstate(app, admin, host.id, 'y'.repeat(501))).status).toBe(400);
    expect((await reinstate(app, admin, host.id, 'y'.repeat(500))).status).toBe(200);
  });

  it('is refused for oneself, for a suspended account, and a reinstatement for one that is not suspended', async () => {
    const app = await startApp();
    const admin = await person(app, ADMIN, ['traveller']);
    const host = await person(app, 'host@example.com', ['host']);

    expect((await suspend(app, admin, admin.id)).status).toBe(409);
    expect((await reinstate(app, admin, host.id)).status).toBe(409);
    expect((await suspend(app, admin, host.id)).status).toBe(200);
    expect((await suspend(app, admin, host.id)).status).toBe(409);
    expect((await reinstate(app, admin, host.id)).status).toBe(200);
    expect((await reinstate(app, admin, host.id)).status).toBe(409);
  });

  it('leaves a closed account closed: neither suspended nor reinstated', async () => {
    const app = await startApp();
    const admin = await person(app, ADMIN, ['traveller']);
    const guest = await person(app, 'guest@example.com', ['traveller']);
    expect((await send(app, 'POST', '/accounts/me/close', undefined, guest.token)).status).toBe(200);

    expect(await json(await send(app, 'GET', `/admin/accounts/${guest.id}`, undefined, admin.token))).toEqual({
      id: guest.id,
      email: null,
      roles: ['traveller'],
      status: 'closed',
    });
    expect((await suspend(app, admin, guest.id)).status).toBe(409);
    expect((await reinstate(app, admin, guest.id)).status).toBe(409);
  });

  it('ends the sign-in and every token, and a reinstated account signs in with a new token only', async () => {
    const app = await startApp();
    const admin = await person(app, ADMIN, ['traveller']);
    const guest = await person(app, 'guest@example.com', ['traveller']);
    const second = await signIn(app, guest.email);

    expect((await suspend(app, admin, guest.id)).status).toBe(200);
    expect((await send(app, 'GET', '/accounts/me', undefined, guest.token)).status).toBe(401);
    expect((await send(app, 'GET', '/accounts/me', undefined, second)).status).toBe(401);
    const refused = await send(app, 'POST', '/accounts/login', { email: guest.email, password: PASSWORD });
    const wrong = await send(app, 'POST', '/accounts/login', { email: guest.email, password: 'wrong password' });
    expect(refused.status).toBe(401);
    expect(await json(refused)).toEqual(await json(wrong));

    expect((await reinstate(app, admin, guest.id)).status).toBe(200);
    expect((await send(app, 'GET', '/accounts/me', undefined, guest.token)).status).toBe(401);
    expect((await send(app, 'GET', '/accounts/me', undefined, second)).status).toBe(401);
    const fresh = await signIn(app, guest.email);
    expect((await send(app, 'GET', '/accounts/me', undefined, fresh)).status).toBe(200);
  });

  it('takes its published listings out of search, quotes, holds and bookings, and puts them back when reinstated', async () => {
    const app = await startApp();
    const admin = await person(app, ADMIN, ['traveller']);
    const host = await person(app, 'host@example.com', ['host']);
    const guest = await person(app, 'guest@example.com', ['traveller']);
    const other = await person(app, 'other@example.com', ['host']);
    const listingId = await published(app, host);
    const otherId = await published(app, other);
    const quoted = await quote(app, guest, listingId, 20, 22);
    const quoteId = (await json<{ id: string }>(quoted)).id;
    expect((await searchIds(app)).sort()).toEqual([listingId, otherId].sort());

    expect((await suspend(app, admin, host.id)).status).toBe(200);
    expect(await searchIds(app)).toEqual([otherId]);
    expect((await quote(app, guest, listingId, 30, 32)).status).toBe(409);
    const hold = { listingId, checkIn: daysFromToday(30), checkOut: daysFromToday(32), guests: 2 };
    expect((await send(app, 'POST', '/holds', hold, guest.token)).status).toBe(409);
    expect((await send(app, 'POST', '/bookings', { quoteId }, guest.token)).status).toBe(409);
    // The listing keeps its status and its page.
    const page = await send(app, 'GET', `/listings/${listingId}`, undefined, guest.token);
    expect(page.status).toBe(200);
    expect((await json(page)).status).toBe('published');

    expect((await reinstate(app, admin, host.id)).status).toBe(200);
    expect((await searchIds(app)).sort()).toEqual([listingId, otherId].sort());
    expect((await send(app, 'POST', '/bookings', { quoteId }, guest.token)).status).toBe(201);
  });

  it('leaves a request waiting for its decision to expire, undecided', async () => {
    const app = await startApp();
    const admin = await person(app, ADMIN, ['traveller']);
    const host = await person(app, 'host@example.com', ['host']);
    const guest = await person(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, host);
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, host.token)).status,
    ).toBe(200);
    const id = await book(app, guest, listingId);

    expect((await suspend(app, admin, host.id)).status).toBe(200);
    expect((await booking(app, id, guest)).status).toBe('requested');
  });

  it('cancels, as the platform, the confirmed stays to come of its listings, and only those', async () => {
    const service = await serviceAt(() => 'accept');
    const app = await startApp({ service });
    const admin = await person(app, ADMIN, ['traveller']);
    const host = await person(app, 'host@example.com', ['host']);
    const guest = await person(app, 'guest@example.com', ['traveller']);
    const other = await person(app, 'other@example.com', ['host']);
    // The traveller reads its notices in Brazilian Portuguese: the cancellation is sent in that language (request 86).
    expect((await send(app, 'PUT', '/accounts/me/language', { language: 'pt-br' }, guest.token)).status).toBe(200);
    const listingId = await published(app, host);
    const otherId = await published(app, other);
    const coming = await book(app, guest, listingId, 10, 13);
    const elsewhere = await book(app, guest, otherId, 10, 13);
    const total = (await booking(app, coming, guest)).total;
    await until(() => service.arrivals.length === 2);
    service.arrivals.length = 0;

    // The host is a traveller too: its own stay elsewhere is its booking as a traveller, and stays.
    const hostStay = await book(app, host, otherId, 20, 22);
    await until(() => service.arrivals.length === 1);
    service.arrivals.length = 0;

    const before = Date.now();
    expect((await suspend(app, admin, host.id)).status).toBe(200);
    const cancelled = await booking(app, coming, guest);
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.cancellation).toEqual({ by: 'platform', at: expect.any(String), refundable: total });
    expect(Date.parse(cancelled.cancellation.at)).toBeGreaterThanOrEqual(before - 1000);
    expect(cancelled.refund).toEqual({ amount: total, status: 'owed' });
    const history = await json<{ status: string; by: string | null }[]>(
      await send(app, 'GET', `/bookings/${coming}/history`, undefined, guest.token),
    );
    expect(history.map(entry => [entry.status, entry.by])).toEqual([
      ['confirmed', null],
      ['cancelled', null],
    ]);
    expect((await booking(app, elsewhere, guest)).status).toBe('confirmed');

    // The nights are free again once reinstated: a new stay on them is booked, and nothing cancelled comes back.
    expect((await reinstate(app, admin, host.id)).status).toBe(200);
    expect((await booking(app, coming, guest)).status).toBe('cancelled');
    await book(app, guest, listingId, 10, 13);
    expect((await booking(app, hostStay, { ...host, token: await signIn(app, host.email) })).status).toBe('confirmed');

    await until(() => service.arrivals.some(arrival => arrival.body.kind === 'booking-cancelled'));
    const notices = service.arrivals.filter(arrival => arrival.body.kind === 'booking-cancelled');
    expect(notices.length).toBe(1);
    expect(notices[0].body).toEqual({
      id: expect.any(String),
      kind: 'booking-cancelled',
      accountId: guest.id,
      bookingId: coming,
      lang: 'pt-BR',
    });
  });

  it('leaves a stay begun, and one whose check-in is today, as they are', async () => {
    const app = await startApp();
    const admin = await person(app, ADMIN, ['traveller']);
    const host = await person(app, 'host@example.com', ['host']);
    const guest = await person(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, host);
    const begun = await book(app, guest, listingId, 2, 4);
    const upcoming = await book(app, guest, listingId, 5, 7);
    // Paid, so that the clock moved two days on does not lapse them.
    for (const id of [begun, upcoming]) {
      expect((await send(app, 'POST', `/bookings/${id}/declare-paid`, undefined, host.token)).status).toBe(200);
    }

    // Two days on, the first stay has begun (check-in is today) and the second is to come.
    const second = await startApp({ clockOffsetDays: 2 });
    expect((await suspend(second, admin, host.id)).status).toBe(200);
    expect((await booking(second, begun, guest)).status).toBe('confirmed');
    expect((await booking(second, upcoming, guest)).status).toBe('cancelled');
  });

  it('sends a notice again until it is accepted, with the same body, and never after', async () => {
    const service = await serviceAt(received => (received < 2 ? 'refuse' : 'accept'));
    const app = await startApp({ service });
    const admin = await person(app, ADMIN, ['traveller']);
    const host = await person(app, 'host@example.com', ['host']);
    const guest = await person(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, host);
    await book(app, guest, listingId);
    await until(() => service.arrivals.length === 3);
    service.arrivals.length = 0;
    // The booking's own notice is accepted already; count from here with a service that refuses twice.
    const refusing = await serviceAt(received => (received < 2 ? 'refuse' : 'accept'));
    await app.stop();
    started.pop();
    const again = await startApp({ service: refusing });

    expect((await suspend(again, admin, host.id)).status).toBe(200);
    await until(() => refusing.arrivals.length >= 3);
    await pause(1500);
    expect(refusing.arrivals.length).toBe(3);
    expect(new Set(refusing.arrivals.map(arrival => JSON.stringify(arrival.body))).size).toBe(1);
    expect(refusing.arrivals.map(arrival => arrival.answered)).toEqual(['refused', 'refused', 'accepted']);
  });

  it('keeps a notice a killed server did not send, and sends it under its id when a server starts again', async () => {
    const silent = await serviceAt(() => 'refuse');
    const app = await startApp({ service: silent });
    const admin = await person(app, ADMIN, ['traveller']);
    const host = await person(app, 'host@example.com', ['host']);
    const guest = await person(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, host);
    const id = await book(app, guest, listingId);
    await until(() => silent.arrivals.length >= 1);
    expect((await suspend(app, admin, host.id)).status).toBe(200);
    await until(() => silent.arrivals.some(arrival => arrival.body.kind === 'booking-cancelled'));
    const first = silent.arrivals.find(arrival => arrival.body.kind === 'booking-cancelled')!.body;
    await app.stop();
    started.pop();

    const accepting = await serviceAt(() => 'accept');
    await startApp({ service: accepting });
    await until(() => accepting.arrivals.some(arrival => arrival.body.kind === 'booking-cancelled'));
    const cancellations = accepting.arrivals.filter(arrival => arrival.body.kind === 'booking-cancelled');
    expect(cancellations.map(arrival => arrival.body)).toEqual([first]);
    expect(first.bookingId).toBe(id);
    await pause(1200);
    expect(accepting.arrivals.filter(arrival => arrival.body.kind === 'booking-cancelled').length).toBe(1);
  });

  it('cancels each booking once when two servers on one database are asked together', async () => {
    const service = await serviceAt(() => 'accept');
    const one = await startApp({ service });
    const two = await startApp({ service });
    const admin = await person(one, ADMIN, ['traveller']);
    const host = await person(one, 'host@example.com', ['host']);
    const guest = await person(one, 'guest@example.com', ['traveller']);
    const listingId = await published(one, host);
    const id = await book(one, guest, listingId);
    await until(() => service.arrivals.length === 1);
    const adminToo = await signIn(two, ADMIN);

    const answers = await Promise.all([
      suspend(one, admin, host.id),
      suspend(two, { ...admin, token: adminToo }, host.id),
    ]);
    expect(answers.map(answer => answer.status).sort()).toEqual([200, 409]);
    await pause(1200);
    const notices = service.arrivals.filter(arrival => arrival.body.kind === 'booking-cancelled');
    expect(notices.length).toBe(1);
    expect(notices[0].body.bookingId).toBe(id);
    const history = await json<{ status: string }[]>(
      await send(two, 'GET', `/bookings/${id}/history`, undefined, guest.token),
    );
    expect(history.filter(entry => entry.status === 'cancelled').length).toBe(1);
  });
});

describe('suspending a host with a paid stay to come', () => {
  async function paid(app: Application, provider: FakeProvider, direct = false) {
    const admin = await person(app, ADMIN, ['traveller']);
    const host = await person(app, 'host@example.com', ['host']);
    const guest = await person(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, host);
    const id = await book(app, guest, listingId);
    const total = (await booking(app, id, guest)).total;
    let paymentId = '';
    if (direct) {
      expect((await send(app, 'POST', `/bookings/${id}/declare-paid`, undefined, host.token)).status).toBe(200);
    } else {
      expect((await send(app, 'POST', `/bookings/${id}/pay`, undefined, guest.token)).status).toBe(201);
      paymentId = [...provider.payments.values()].at(-1)!.id;
      const body = JSON.stringify({
        id: 'evt_1',
        type: 'payment.succeeded',
        created: Math.floor(Date.now() / 1000),
        data: { id: paymentId, status: 'succeeded', fee: 0 },
      });
      const t = Math.floor(Date.now() / 1000);
      const signature = createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex');
      const delivered = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${signature}` },
        body,
      });
      expect(delivered.status).toBe(200);
    }
    return { admin, host, guest, id, total, paymentId };
  }

  const refundAsks = (provider: FakeProvider) =>
    provider.requests.filter(request => request.method === 'POST' && request.path === '/refunds');

  it('refunds it once through the provider: owed, pending, then refunded when the provider says so', async () => {
    const provider = await providerAt();
    const app = await startApp({ provider });
    const { admin, host, guest, id, total, paymentId } = await paid(app, provider);

    expect((await suspend(app, admin, host.id)).status).toBe(200);
    await until(() => refundAsks(provider).length === 1);
    expect(refundAsks(provider)[0].body).toEqual({ payment: paymentId, amount: total, reference: id, currency: 'EUR' });
    expect((await booking(app, id, guest)).refund).toEqual({ amount: total, status: 'pending' });

    const refund = provider.refunds.get('re_1')!;
    const body = JSON.stringify({
      id: 'evt_2',
      type: 'refund.succeeded',
      created: Math.floor(Date.now() / 1000),
      data: { id: refund.id, payment: paymentId, amount: total, status: 'succeeded' },
    });
    const t = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex');
    await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${signature}` },
      body,
    });
    expect((await booking(app, id, guest)).refund).toEqual({ amount: total, status: 'refunded' });
    await pause(1500);
    expect(refundAsks(provider).length).toBe(1);
  });

  it('never refunds more than is left of what was paid, a refund the host gave counted', async () => {
    const provider = await providerAt();
    const app = await startApp({ provider });
    const { admin, host, id, total, paymentId } = await paid(app, provider);
    const given = await send(app, 'POST', `/bookings/${id}/refunds`, { amount: 5000, reason: 'a gift' }, host.token);
    expect(given.status).toBe(201);
    await until(() => refundAsks(provider).length === 1);

    expect((await suspend(app, admin, host.id)).status).toBe(200);
    await until(() => refundAsks(provider).length === 2);
    expect(refundAsks(provider)[1].body).toEqual({
      payment: paymentId,
      amount: total - 5000,
      reference: id,
      currency: 'EUR',
    });
  });

  it('sends nothing to the provider for a stay declared paid directly', async () => {
    const provider = await providerAt();
    const app = await startApp({ provider });
    const { admin, host, guest, id, total } = await paid(app, provider, true);

    expect((await suspend(app, admin, host.id)).status).toBe(200);
    await pause(2500);
    expect(refundAsks(provider).length).toBe(0);
    expect((await booking(app, id, guest)).refund).toEqual({ amount: total, status: 'owed' });
  });
});
