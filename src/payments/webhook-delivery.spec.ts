import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication, Application } from '../app';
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

let directory: string;
const started: Application[] = [];
const providers: FakeProvider[] = [];
const savedEnvironment: Record<string, string | undefined> = {};

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-webhook-delivery-'));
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
  rmSync(directory, { recursive: true, force: true });
});

async function withPayments(): Promise<{ app: Application; provider: FakeProvider }> {
  const provider = await startFakeProvider(KEY);
  providers.push(provider);
  const app = await createApplication({
    databasePath: join(directory, 'openstay.db'),
    paymentProviderUrl: provider.url,
    paymentProviderKey: KEY,
    paymentWebhookSecret: SECRET,
  });
  await app.start(0);
  started.push(app);
  return { app, provider };
}

function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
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
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

const host = (app: Application) => account(app, 'host@example.com', ['host']);
const traveller = (app: Application) => account(app, 'traveller@example.com', ['traveller']);

async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

async function bookingOf(app: Application, booker: Account, listingId: string): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(10), checkOut: daysFromToday(13), guests: 2 },
    booker.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const response = await send(app, 'POST', '/bookings', { quoteId }, booker.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function paymentStatus(app: Application, id: string, viewer: Account): Promise<string | undefined> {
  const response = await send(app, 'GET', `/bookings/${id}`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { payment: { status: string } | null }).payment?.status;
}

async function askToPay(app: Application, id: string, payer: Account): Promise<string> {
  const response = await send(app, 'POST', `/bookings/${id}/pay`, undefined, payer.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { paymentId: string }).paymentId;
}

/** A webhook as the provider sends it: its own id, its type, when it was created, and its data, signed at that time. */
async function deliver(
  app: Application,
  event: { id: string; type: string; data: object; created?: number },
): Promise<number> {
  const created = event.created ?? nowSeconds();
  const body = JSON.stringify({ id: event.id, type: event.type, created, data: event.data });
  const signature = createHmac('sha256', SECRET).update(`${created}.${body}`).digest('hex');
  const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': `t=${created},v1=${signature}` },
    body,
  });
  return response.status;
}

describe('a webhook delivered twice', () => {
  it('with the same event id changes things once: a status set by a later event is not set back by the first one again', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const opened = await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token);
    const { id: accountId } = (await opened.json()) as { id: string };
    expect(provider.accounts.size).toBe(1);
    const t = nowSeconds();

    // Two events created in the same second: the enabling one, then the disabling one, with the same time.
    const enable = {
      id: 'evt_enable',
      type: 'account.updated',
      data: { id: accountId, status: 'enabled' },
      created: t,
    };
    const disable = {
      id: 'evt_disable',
      type: 'account.updated',
      data: { id: accountId, status: 'disabled' },
      created: t,
    };
    expect(await deliver(app, enable)).toBe(200);
    expect(await deliver(app, disable)).toBe(200);
    expect(await deliver(app, enable)).toBe(200);

    const read = (await (await send(app, 'GET', '/hosts/me/payout-account', undefined, owner.token)).json()) as {
      status: string;
    };
    expect(read.status).toBe('disabled');
  });

  it('with the same event id changes the payment once: a second copy with another fee leaves the first fee', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const paymentId = await askToPay(app, id, guest);

    expect(await deliver(app, { id: 'evt_paid', type: 'payment.succeeded', data: { id: paymentId, fee: 40 } })).toBe(
      200,
    );
    expect(await deliver(app, { id: 'evt_paid', type: 'payment.succeeded', data: { id: paymentId, fee: 99 } })).toBe(
      200,
    );

    const read = (await (await send(app, 'GET', `/bookings/${id}`, undefined, guest.token)).json()) as {
      payment: { status: string; fee: number };
    };
    expect(read.payment).toEqual({
      status: 'paid',
      amount: expect.any(Number),
      fee: 40,
      refunded: 0,
      dueBy: expect.any(String),
      verified: true,
      disputed: false,
    });
  });
});

describe('webhooks that arrive out of order', () => {
  it('a requires_action that arrives after the success does not move the payment back', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const paymentId = await askToPay(app, id, guest);

    expect(await deliver(app, { id: 'evt_paid', type: 'payment.succeeded', data: { id: paymentId, fee: 300 } })).toBe(
      200,
    );
    expect(
      await deliver(app, {
        id: 'evt_action',
        type: 'payment.requires_action',
        data: { id: paymentId, actionUrl: 'https://bank.example.test/3ds' },
      }),
    ).toBe(200);

    expect(await paymentStatus(app, id, guest)).toBe('paid');
  });

  it('a failure that arrives after the success changes nothing, whatever came before it', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const paymentId = await askToPay(app, id, guest);

    expect(
      await deliver(app, {
        id: 'evt_action',
        type: 'payment.requires_action',
        data: { id: paymentId, actionUrl: 'https://bank.example.test/3ds' },
      }),
    ).toBe(200);
    expect(await deliver(app, { id: 'evt_paid', type: 'payment.succeeded', data: { id: paymentId, fee: 300 } })).toBe(
      200,
    );
    expect(await deliver(app, { id: 'evt_failed', type: 'payment.failed', data: { id: paymentId } })).toBe(200);

    expect(await paymentStatus(app, id, guest)).toBe('paid');
  });

  it('a requires_action that arrives after a failure does not revive the payment: the booking stays due', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const paymentId = await askToPay(app, id, guest);

    expect(await deliver(app, { id: 'evt_failed', type: 'payment.failed', data: { id: paymentId } })).toBe(200);
    expect(
      await deliver(app, {
        id: 'evt_action',
        type: 'payment.requires_action',
        data: { id: paymentId, actionUrl: 'https://bank.example.test/3ds' },
      }),
    ).toBe(200);

    expect(await paymentStatus(app, id, guest)).toBe('due');
  });
});
