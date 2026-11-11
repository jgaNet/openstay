import { createHmac } from 'node:crypto';
import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';
import { FakeProvider, startFakeProvider } from './fake-provider';

const PASSWORD = 'correct horse';
const KEY = 'sk_test_key';
const SECRET = 'whsec_test_secret';
const DAY_MS = 86_400_000;
const PAYMENT_ENV = ['PAYMENT_PROVIDER_URL', 'PAYMENT_PROVIDER_KEY', 'PAYMENT_WEBHOOK_SECRET'] as const;
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

interface Account {
  id: string;
  token: string;
}

interface Payment {
  status: 'due' | 'pending' | 'paid';
  amount: number;
  fee: number;
}

interface BookingBody {
  id: string;
  status: string;
  checkIn: string;
  checkOut: string;
  total: number;
  payment: Payment | null;
}

let databaseUrl: string;
const started: Application[] = [];
const providers: FakeProvider[] = [];
const savedEnvironment: Record<string, string | undefined> = {};

beforeEach(async () => {
  databaseUrl = await testDatabase();
  for (const name of PAYMENT_ENV) {
    savedEnvironment[name] = process.env[name];
    delete process.env[name];
  }
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  for (const provider of providers.splice(0)) {
    await provider.close();
  }
  for (const name of PAYMENT_ENV) {
    if (savedEnvironment[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnvironment[name];
  }
});

async function start(
  options: { paymentProviderUrl?: string; paymentProviderKey?: string; paymentWebhookSecret?: string } = {},
): Promise<Application> {
  const app = await createApplication({ databaseUrl, ...options });
  await app.start(0);
  started.push(app);
  return app;
}

async function providerAt(): Promise<FakeProvider> {
  const provider = await startFakeProvider(KEY);
  providers.push(provider);
  return provider;
}

/** A started server with a provider and a webhook secret, the way payments are set up on a server. */
async function withPayments(): Promise<{ app: Application; provider: FakeProvider }> {
  const provider = await providerAt();
  const app = await start({ paymentProviderUrl: provider.url, paymentProviderKey: KEY, paymentWebhookSecret: SECRET });
  return { app, provider };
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

const nowSeconds = () => Math.floor(Date.now() / 1000);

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
const traveller = (app: Application) => account(app, 'traveller@example.com', ['traveller']);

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

/** Books the stay from `from` to `to`, nights from now, and answers the booking's id, expecting it to be made. */
async function bookingOf(app: Application, booker: Account, listingId: string, from = 10, to = 13): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    booker.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const response = await send(app, 'POST', '/bookings', { quoteId }, booker.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function read(app: Application, id: string, viewer: Account): Promise<BookingBody> {
  const response = await send(app, 'GET', `/bookings/${id}`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as BookingBody;
}

const pay = (app: Application, id: string, payer: Account) =>
  send(app, 'POST', `/bookings/${id}/pay`, undefined, payer.token);

/** A webhook body as the provider sends it: an event of the type, about the data, created now. */
function eventBody(type: string, data: object): string {
  return JSON.stringify({ id: `evt_${Math.random().toString(36).slice(2)}`, type, created: nowSeconds(), data });
}

/** The headers the provider sends with a body: its signature over `<t>.<body>`, keyed with the secret. */
function signed(body: string): Record<string, string> {
  const t = nowSeconds();
  const signature = createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex');
  return { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${signature}` };
}

async function deliver(app: Application, type: string, data: object): Promise<number> {
  const body = eventBody(type, data);
  const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
    method: 'POST',
    headers: signed(body),
    body,
  });
  return response.status;
}

/** The provider says the payment succeeded, with the fee it took. */
const succeed = (app: Application, paymentId: string, fee: number) =>
  deliver(app, 'payment.succeeded', { id: paymentId, status: 'succeeded', fee });

const fail = (app: Application, paymentId: string) =>
  deliver(app, 'payment.failed', { id: paymentId, reason: 'declined' });

/** Pays a booking and answers the payment's id, expecting the payment to be asked for now. */
async function askToPay(app: Application, id: string, payer: Account): Promise<string> {
  const response = await pay(app, id, payer);
  expect(response.status).toBe(201);
  return ((await response.json()) as { paymentId: string }).paymentId;
}

describe('what a booking owes', () => {
  it('a confirmed booking owes its total: due, for the total, with no fee yet', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));

    const booking = await read(app, id, guest);
    expect(booking.status).toBe('confirmed');
    expect(booking.payment).toEqual({
      status: 'due',
      amount: booking.total,
      fee: 0,
      refunded: 0,
      dueBy: expect.any(String),
      verified: false,
      disputed: false,
      transfer: null,
    });
  });

  it('a request waiting for its host owes nothing, and owes its total once the host accepts it', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner, 'request'));

    expect((await read(app, id, guest)).payment).toBeNull();
    expect((await send(app, 'POST', `/bookings/${id}/accept`, undefined, owner.token)).status).toBe(200);
    const accepted = await read(app, id, guest);
    expect(accepted.payment).toEqual({
      status: 'due',
      amount: accepted.total,
      fee: 0,
      refunded: 0,
      dueBy: expect.any(String),
      verified: false,
      disputed: false,
      transfer: null,
    });
  });

  it('a request declined owes nothing', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner, 'request'));

    expect((await send(app, 'POST', `/bookings/${id}/decline`, undefined, owner.token)).status).toBe(200);
    expect((await read(app, id, guest)).payment).toBeNull();
  });

  it('a booking cancelled before it was paid owes nothing', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));

    expect((await send(app, 'POST', `/bookings/${id}/cancel`, undefined, guest.token)).status).toBe(200);
    expect((await read(app, id, guest)).payment).toBeNull();
  });

  it('is read by the host of the listing too, and by no one else', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const stranger = await account(app, 'stranger@example.com', ['traveller']);
    const id = await bookingOf(app, guest, await published(app, owner));

    expect((await read(app, id, owner)).payment).toEqual({
      status: 'due',
      dueBy: expect.any(String),
      verified: false,
      disputed: false,
      transfer: null,
      amount: (await read(app, id, guest)).total,
      fee: 0,
      refunded: 0,
    });
    expect((await send(app, 'GET', `/bookings/${id}`, undefined, stranger.token)).status).toBe(404);
  });
});

describe('paying a booking', () => {
  it('asks the provider for the total, with the booking as the reference, and answers its id and payUrl as given', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const total = (await read(app, id, guest)).total;

    const response = await pay(app, id, guest);
    expect(response.status).toBe(201);
    const { paymentId, payUrl } = (await response.json()) as { paymentId: string; payUrl: string };

    const asked = provider.requests.filter(request => request.path === '/payments');
    expect(asked).toHaveLength(1);
    expect(asked[0].body).toEqual({ amount: total, reference: id, currency: 'EUR' });
    expect(provider.payments.get(paymentId)).toMatchObject({ amount: total, reference: id, payUrl });
  });

  it('while a payment is under way, paying again gives that same payment and asks the provider nothing', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const first = await askToPay(app, id, guest);

    const again = await pay(app, id, guest);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(
      expect.objectContaining({ paymentId: first, payUrl: provider.payments.get(first)!.payUrl }),
    );
    expect(provider.payments.size).toBe(1);
    expect((await read(app, id, guest)).payment).toEqual({
      status: 'pending',
      dueBy: expect.any(String),
      verified: false,
      disputed: false,
      transfer: null,
      amount: (await read(app, id, guest)).total,
      fee: 0,
      refunded: 0,
    });
  });

  it('asked at once, several times, gives the traveller one payment at the provider', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));

    const answers = await Promise.all([
      await pay(app, id, guest),
      await pay(app, id, guest),
      await pay(app, id, guest),
    ]);
    const ids = await Promise.all(
      answers.map(async answer => ((await answer.json()) as { paymentId: string }).paymentId),
    );

    expect(answers.every(answer => answer.status === 201 || answer.status === 200)).toBe(true);
    expect(new Set(ids).size).toBe(1);
    expect(provider.payments.size).toBe(1);
  });

  it('a booking stays pending until the provider says the payment succeeded, and the status of the booking does not change', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const paymentId = await askToPay(app, id, guest);

    expect((await read(app, id, guest)).payment?.status).toBe('pending');
    expect(await succeed(app, paymentId, 312)).toBe(200);

    const booking = await read(app, id, guest);
    expect(booking.status).toBe('confirmed');
    expect(booking.payment).toEqual({
      status: 'paid',
      amount: booking.total,
      fee: 312,
      refunded: 0,
      dueBy: expect.any(String),
      verified: true,
      disputed: false,
      transfer: null,
    });
  });

  it('shows the provider’s fee to the cent, as it gave it, and adds nothing to the total the traveller pays', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const paymentId = await askToPay(app, id, guest);
    const total = (await read(app, id, guest)).total;

    await succeed(app, paymentId, 1);
    const booking = await read(app, id, guest);
    expect(booking.payment).toEqual({
      status: 'paid',
      amount: total,
      fee: 1,
      refunded: 0,
      dueBy: expect.any(String),
      verified: true,
      disputed: false,
      transfer: null,
    });
    expect(booking.total).toBe(total);
  });

  it('a payment that failed leaves the booking due again, and paying again makes a new payment', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const first = await askToPay(app, id, guest);

    expect(await fail(app, first)).toBe(200);
    expect((await read(app, id, guest)).payment?.status).toBe('due');

    const second = await askToPay(app, id, guest);
    expect(second).not.toBe(first);
    expect(provider.payments.size).toBe(2);
    expect((await read(app, id, guest)).payment?.status).toBe('pending');
  });

  it('a paid booking cannot be paid again, and a payment the provider reports failed after success changes nothing', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const paymentId = await askToPay(app, id, guest);
    await succeed(app, paymentId, 300);

    expect((await pay(app, id, guest)).status).toBe(409);
    expect(await fail(app, paymentId)).toBe(200);
    expect((await read(app, id, guest)).payment).toEqual({
      status: 'paid',
      dueBy: expect.any(String),
      verified: true,
      disputed: false,
      transfer: null,
      amount: (await read(app, id, guest)).total,
      fee: 300,
      refunded: 0,
    });
    expect(provider.payments.size).toBe(1);
  });

  it('is made only by the traveller: the host is refused (403), and anyone else sees no such booking (404)', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const stranger = await account(app, 'stranger@example.com', ['traveller']);
    const id = await bookingOf(app, guest, await published(app, owner));

    expect((await pay(app, id, owner)).status).toBe(403);
    expect((await pay(app, id, stranger)).status).toBe(404);
    expect((await read(app, id, guest)).payment?.status).toBe('due');
  });

  it('is refused (409) for a request waiting for its host, and for a booking cancelled before it was paid', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const waiting = await bookingOf(app, guest, await published(app, owner, 'request'), 10, 13);
    const cancelled = await bookingOf(app, guest, await published(app, owner), 20, 23);
    await send(app, 'POST', `/bookings/${cancelled}/cancel`, undefined, guest.token);

    expect((await pay(app, waiting, guest)).status).toBe(409);
    expect((await pay(app, cancelled, guest)).status).toBe(409);
    expect(provider.payments.size).toBe(0);
  });

  it('a booking whose payment is under way or paid cannot change its dates, and one whose payment failed can', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const changeTo = (checkIn: number, checkOut: number) =>
      send(
        app,
        'POST',
        `/bookings/${id}/change-dates`,
        { checkIn: daysFromToday(checkIn), checkOut: daysFromToday(checkOut) },
        guest.token,
      );

    const first = await askToPay(app, id, guest);
    expect((await changeTo(20, 22)).status).toBe(409);
    expect((await read(app, id, guest)).checkIn).toBe(daysFromToday(10));

    await succeed(app, first, 0);
    expect((await changeTo(20, 22)).status).toBe(409);
  });

  it('after a payment failed, the dates can change, and the booking is due its new total', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const before = (await read(app, id, guest)).total;
    const paymentId = await askToPay(app, id, guest);
    await fail(app, paymentId);

    const changed = await send(
      app,
      'POST',
      `/bookings/${id}/change-dates`,
      { checkIn: daysFromToday(20), checkOut: daysFromToday(22) },
      guest.token,
    );
    expect(changed.status).toBe(200);
    const booking = await read(app, id, guest);
    expect(booking.total).not.toBe(before);
    expect(booking.payment).toEqual({
      status: 'due',
      amount: booking.total,
      fee: 0,
      refunded: 0,
      dueBy: expect.any(String),
      verified: false,
      disputed: false,
      transfer: null,
    });
  });

  it('a payment the provider failed to answer with an address does not hold the dates: they can change', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));

    provider.mode = 'opened-then-down';
    expect((await pay(app, id, guest)).status).toBe(424);
    const changed = await send(
      app,
      'POST',
      `/bookings/${id}/change-dates`,
      { checkIn: daysFromToday(20), checkOut: daysFromToday(22) },
      guest.token,
    );
    expect(changed.status).toBe(200);

    // The payment the provider opened for the old stay is given up, so the new stay is paid as a new payment.
    provider.mode = 'ok';
    const retried = await pay(app, id, guest);
    expect(retried.status).toBe(201);
    const { paymentId } = (await retried.json()) as { paymentId: string };
    expect(provider.payments.get(paymentId)!.amount).toBe((await read(app, id, guest)).total);
  });

  it('is refused (424) while the provider is down, keeps nothing, and is answered once it is back', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));

    provider.mode = 'down';
    expect((await pay(app, id, guest)).status).toBe(424);
    expect((await read(app, id, guest)).payment?.status).toBe('due');

    provider.mode = 'ok';
    expect((await pay(app, id, guest)).status).toBe(201);
    expect(provider.payments.size).toBe(1);
  });

  it('a payment the provider opened before failing is the one the next ask gets, never a second', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));

    provider.mode = 'opened-then-down';
    expect((await pay(app, id, guest)).status).toBe(424);
    expect(provider.payments.size).toBe(1);
    expect((await read(app, id, guest)).payment?.status).toBe('due');

    provider.mode = 'ok';
    const retried = await pay(app, id, guest);
    expect(retried.status).toBe(201);
    const { paymentId } = (await retried.json()) as { paymentId: string };
    expect(provider.payments.size).toBe(1);
    expect(provider.payments.has(paymentId)).toBe(true);
    expect((await read(app, id, guest)).payment?.status).toBe('pending');
    expect((await pay(app, id, guest)).status).toBe(200);
    expect(provider.payments.size).toBe(1);
  });

  it('is refused (424) when the provider answers something that is not a payment, and keeps nothing', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));

    provider.mode = 'malformed';
    expect((await pay(app, id, guest)).status).toBe(424);
    expect((await read(app, id, guest)).payment?.status).toBe('due');
  });

  it('is refused (409) on a server without a provider, and the booking still reads as due', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));

    expect((await pay(app, id, guest)).status).toBe(409);
    expect((await read(app, id, guest)).payment?.status).toBe('due');
  });

  it('is kept after the application restarts: the payment still waits for the provider, and its events still apply', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const paymentId = await askToPay(app, id, guest);

    await app.stop();
    started.splice(started.indexOf(app), 1);
    const restarted = await start({
      paymentProviderUrl: provider.url,
      paymentProviderKey: KEY,
      paymentWebhookSecret: SECRET,
    });

    expect((await read(restarted, id, guest)).payment?.status).toBe('pending');
    expect(await succeed(restarted, paymentId, 99)).toBe(200);
    expect((await read(restarted, id, guest)).payment).toEqual({
      status: 'paid',
      dueBy: expect.any(String),
      verified: true,
      disputed: false,
      transfer: null,
      amount: (await read(restarted, id, guest)).total,
      fee: 99,
      refunded: 0,
    });
  });
});

describe('the provider’s payment events', () => {
  it('a success that does not name its fee is refused (400) and changes nothing', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const paymentId = await askToPay(app, id, guest);

    expect(await deliver(app, 'payment.succeeded', { id: paymentId, status: 'succeeded' })).toBe(400);
    expect(await deliver(app, 'payment.succeeded', { id: paymentId, fee: -5 })).toBe(400);
    expect(await deliver(app, 'payment.succeeded', { id: paymentId, fee: 2.5 })).toBe(400);
    expect((await read(app, id, guest)).payment?.status).toBe('pending');
  });

  it('a failure that does not name its payment is refused (400) and changes nothing', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    await askToPay(app, id, guest);

    expect(await deliver(app, 'payment.failed', { reason: 'declined' })).toBe(400);
    expect((await read(app, id, guest)).payment?.status).toBe('pending');
  });

  it('an event about a payment OpenStay does not hold is answered 2xx and changes nothing', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    await askToPay(app, id, guest);

    expect(await succeed(app, 'pay_unknown', 10)).toBe(200);
    expect(await fail(app, 'pay_unknown')).toBe(200);
    expect((await read(app, id, guest)).payment?.status).toBe('pending');
  });

  it('a repeated success is answered 2xx and leaves the same fee', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const paymentId = await askToPay(app, id, guest);

    expect(await succeed(app, paymentId, 40)).toBe(200);
    expect(await succeed(app, paymentId, 40)).toBe(200);
    expect((await read(app, id, guest)).payment?.fee).toBe(40);
  });
});

describe('strong authentication', () => {
  const ACTION_URL = 'https://bank.example.test/authenticate/3ds';

  /** The provider asks the traveller to act on a payment, at `actionUrl`. */
  const requireAction = (app: Application, paymentId: string, actionUrl = ACTION_URL) =>
    deliver(app, 'payment.requires_action', { id: paymentId, actionUrl });

  it('the provider asks for strong authentication: the payment reads requires_action, with the actionUrl it gave', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const paymentId = await askToPay(app, id, guest);

    expect(await requireAction(app, paymentId)).toBe(200);

    const booking = await read(app, id, guest);
    expect(booking.status).toBe('confirmed');
    expect(booking.payment).toEqual({
      status: 'requires_action',
      dueBy: expect.any(String),
      verified: false,
      disputed: false,
      transfer: null,
      amount: booking.total,
      fee: 0,
      refunded: 0,
      actionUrl: ACTION_URL,
    });
  });

  it('the payment reads requires_action after a restart, with the same actionUrl', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const paymentId = await askToPay(app, id, guest);
    await requireAction(app, paymentId);

    await app.stop();
    started.splice(started.indexOf(app), 1);
    const restarted = await start({
      paymentProviderUrl: provider.url,
      paymentProviderKey: KEY,
      paymentWebhookSecret: SECRET,
    });

    expect((await read(restarted, id, guest)).payment).toEqual(
      expect.objectContaining({ status: 'requires_action', actionUrl: ACTION_URL }),
    );
  });

  it('a traveller who never acts leaves the payment requires_action: other events do not move it', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const paymentId = await askToPay(app, id, guest);
    await requireAction(app, paymentId);

    expect(await requireAction(app, paymentId)).toBe(200);
    expect(await requireAction(app, paymentId, 'https://bank.example.test/another')).toBe(200);
    expect(await fail(app, 'pay_unknown')).toBe(200);
    expect((await read(app, id, guest)).payment).toEqual(
      expect.objectContaining({ status: 'requires_action', actionUrl: ACTION_URL }),
    );
  });

  it('the payment stays requires_action until the provider says it succeeded, and then reads paid with its fee', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const paymentId = await askToPay(app, id, guest);
    await requireAction(app, paymentId);

    expect(await succeed(app, paymentId, 250)).toBe(200);
    const booking = await read(app, id, guest);
    expect(booking.status).toBe('confirmed');
    expect(booking.payment).toEqual({
      status: 'paid',
      amount: booking.total,
      fee: 250,
      refunded: 0,
      dueBy: expect.any(String),
      verified: true,
      disputed: false,
      transfer: null,
    });
  });

  it('the provider says it failed: the booking is due again, and paying again makes a new payment', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const first = await askToPay(app, id, guest);
    await requireAction(app, first);

    expect(await fail(app, first)).toBe(200);
    expect((await read(app, id, guest)).payment?.status).toBe('due');

    const second = await askToPay(app, id, guest);
    expect(second).not.toBe(first);
    expect(provider.payments.size).toBe(2);
    expect((await read(app, id, guest)).payment?.status).toBe('pending');
  });

  it('paying again while the traveller must act gives the same payment and its actionUrl, and asks the provider nothing', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const paymentId = await askToPay(app, id, guest);
    await requireAction(app, paymentId);

    const again = await pay(app, id, guest);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({
      paymentId,
      payUrl: provider.payments.get(paymentId)!.payUrl,
      actionUrl: ACTION_URL,
    });
    expect(provider.payments.size).toBe(1);
    expect(provider.requests.filter(request => request.path === '/payments')).toHaveLength(1);
  });

  it('a payment that is not waiting for the traveller answers no actionUrl', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const paymentId = await askToPay(app, id, guest);

    const again = await pay(app, id, guest);
    expect(await again.json()).toEqual({ paymentId, payUrl: provider.payments.get(paymentId)!.payUrl });
  });

  it('a payment the provider says succeeded before it asked for action stays paid, and the action request changes nothing', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const paymentId = await askToPay(app, id, guest);
    await succeed(app, paymentId, 60);

    expect(await requireAction(app, paymentId)).toBe(200);
    expect((await read(app, id, guest)).payment).toEqual({
      status: 'paid',
      dueBy: expect.any(String),
      verified: true,
      disputed: false,
      transfer: null,
      amount: (await read(app, id, guest)).total,
      fee: 60,
      refunded: 0,
    });
  });

  it('a payment waiting for the traveller to act holds the dates, as a payment under way does', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const changeTo = (checkIn: number, checkOut: number) =>
      send(
        app,
        'POST',
        `/bookings/${id}/change-dates`,
        { checkIn: daysFromToday(checkIn), checkOut: daysFromToday(checkOut) },
        guest.token,
      );

    const paymentId = await askToPay(app, id, guest);
    await requireAction(app, paymentId);
    expect((await changeTo(20, 22)).status).toBe(409);
    expect((await read(app, id, guest)).checkIn).toBe(daysFromToday(10));
  });

  it('a requires_action event that does not name its payment or its actionUrl is refused (400) and changes nothing', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const paymentId = await askToPay(app, id, guest);

    expect(await deliver(app, 'payment.requires_action', { id: paymentId })).toBe(400);
    expect(await deliver(app, 'payment.requires_action', { actionUrl: ACTION_URL })).toBe(400);
    expect(await deliver(app, 'payment.requires_action', { id: paymentId, actionUrl: 42 })).toBe(400);
    expect((await read(app, id, guest)).payment?.status).toBe('pending');
  });

  it('an action request for a payment OpenStay does not hold is answered 2xx and changes nothing', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    await askToPay(app, id, guest);

    expect(await requireAction(app, 'pay_unknown')).toBe(200);
    expect((await read(app, id, guest)).payment?.status).toBe('pending');
  });
});
