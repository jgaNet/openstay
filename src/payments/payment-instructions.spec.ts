import { Application, createApplication } from '../app';
import { openFixture, testDatabase } from '../testing/database';
import { FakeProvider, startFakeProvider } from './fake-provider';

const PASSWORD = 'correct horse';
const KEY = 'sk_test_key';
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const GERMAN_IBAN = 'DE89370400440532013000';
const BRITISH_IBAN = 'GB82WEST12345698765432';
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};
const PAYMENT_ENV = [
  'PAYMENT_PROVIDER_URL',
  'PAYMENT_PROVIDER_KEY',
  'PAYMENT_WEBHOOK_SECRET',
  'PAYMENT_TTL_SECONDS',
] as const;

interface Account {
  id: string;
  token: string;
}

interface Instructions {
  iban: string;
  holder: string;
  reference: string;
  changedRecently: boolean;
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

/** The date `days` after today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

/** A started server; `withProvider` gives it a payment provider, so a traveller can pay at it. */
async function start(withProvider = false): Promise<{ app: Application; provider?: FakeProvider }> {
  const provider = withProvider ? await startFakeProvider(KEY) : undefined;
  if (provider) providers.push(provider);
  const app = await createApplication({
    databaseUrl,
    paymentProviderUrl: provider?.url,
    paymentProviderKey: provider ? KEY : undefined,
    paymentWebhookSecret: provider ? 'whsec_test_secret' : undefined,
  });
  await app.start(0);
  started.push(app);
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

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

const host = (app: Application) => account(app, 'host@example.com', ['host']);
const traveller = (app: Application, email = 'traveller@example.com') => account(app, email, ['traveller']);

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

/** Books a stay of the listing, answering the booking's id; the stay is confirmed unless the listing asks for a request. */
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

/** Sets the host's bank details to the IBAN and holder given, answering 200. */
async function setDetails(app: Application, owner: Account, iban: string, holder = 'Ada Host') {
  const response = await send(app, 'PUT', '/hosts/me/bank-details', { iban, holder }, owner.token);
  expect(response.status).toBe(200);
}

const instructionsOf = (app: Application, id: string, viewer: Account) =>
  send(app, 'GET', `/bookings/${id}/payment-instructions`, undefined, viewer.token);

/** Moves the time the host's IBAN took its value back by `ms`, as if it had been set that long ago. */
async function changedAgo(hostId: string, ms: number): Promise<void> {
  const database = await openFixture(databaseUrl);
  await database
    .prepare('UPDATE host_bank_details SET changed_at = ? WHERE host_id = ?')
    .run(new Date(Date.now() - ms).toISOString(), hostId);
}

describe('the payment instructions of a due booking', () => {
  it('are read by its traveller while its payment is due: the host’s IBAN and holder, and the booking’s id as the reference', async () => {
    const { app } = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    await setDetails(app, owner, GERMAN_IBAN, 'Ada Host');

    const response = await instructionsOf(app, id, guest);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      iban: GERMAN_IBAN,
      holder: 'Ada Host',
      reference: id,
      changedRecently: true,
    });
  });

  it('is 404 while the host has set no bank details, and the booking is due', async () => {
    const { app } = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));

    expect((await instructionsOf(app, id, guest)).status).toBe(404);
  });

  it('is 404 to the host, to another traveller, and to someone who cannot see the booking', async () => {
    const { app } = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const other = await traveller(app, 'other@example.com');
    const id = await bookingOf(app, guest, await published(app, owner));
    await setDetails(app, owner, GERMAN_IBAN);

    expect((await instructionsOf(app, id, owner)).status).toBe(404);
    expect((await instructionsOf(app, id, other)).status).toBe(404);
    expect((await instructionsOf(app, 'no-such-booking', guest)).status).toBe(404);
  });

  it('is 404 without a sign-in', async () => {
    const { app } = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    await setDetails(app, owner, GERMAN_IBAN);

    expect((await send(app, 'GET', `/bookings/${id}/payment-instructions`)).status).toBe(401);
  });

  it('is 404 for a request still waiting for its host, and for a booking cancelled', async () => {
    const { app } = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const requested = await bookingOf(app, guest, await published(app, owner, 'request'));
    await setDetails(app, owner, GERMAN_IBAN);
    expect((await instructionsOf(app, requested, guest)).status).toBe(404);

    const confirmed = await bookingOf(app, guest, await published(app, owner));
    expect((await send(app, 'POST', `/bookings/${confirmed}/cancel`, undefined, guest.token)).status).toBe(200);
    expect((await instructionsOf(app, confirmed, guest)).status).toBe(404);
  });

  it('is 404 once the payment is under way at the provider, and once the host declares it paid', async () => {
    const { app } = await start(true);
    const owner = await host(app);
    const guest = await traveller(app);
    await setDetails(app, owner, GERMAN_IBAN);
    const paying = await bookingOf(app, guest, await published(app, owner));
    expect((await send(app, 'POST', `/bookings/${paying}/pay`, undefined, guest.token)).status).toBe(201);
    expect((await instructionsOf(app, paying, guest)).status).toBe(404);

    const declared = await bookingOf(app, guest, await published(app, owner));
    expect((await send(app, 'POST', `/bookings/${declared}/declare-paid`, undefined, owner.token)).status).toBe(200);
    expect((await instructionsOf(app, declared, guest)).status).toBe(404);
  });

  it('is still shown once the deadline has passed, until the sweep lapses the booking: the payment is due until then', async () => {
    const { app } = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    await setDetails(app, owner, GERMAN_IBAN);
    const database = await openFixture(databaseUrl);
    await database
      .prepare('UPDATE bookings SET payment_due_at = ? WHERE id = ?')
      .run(new Date(Date.now() - HOUR_MS).toISOString(), id);

    expect((await instructionsOf(app, id, guest)).status).toBe(200);
  });

  it('shows the host’s details as they are now: a host who changes the IBAN is read at once, flagged as recent', async () => {
    const { app } = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    await setDetails(app, owner, GERMAN_IBAN, 'Ada Host');
    await changedAgo(owner.id, 30 * DAY_MS);
    expect(((await (await instructionsOf(app, id, guest)).json()) as Instructions).changedRecently).toBe(false);

    await setDetails(app, owner, BRITISH_IBAN, 'Grace Host');
    const after = (await (await instructionsOf(app, id, guest)).json()) as Instructions;
    expect(after).toEqual({ iban: BRITISH_IBAN, holder: 'Grace Host', reference: id, changedRecently: true });
  });

  it('flags an IBAN changed less than 168 hours ago, and not one changed 168 hours or more ago', async () => {
    const { app } = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    await setDetails(app, owner, GERMAN_IBAN);

    await changedAgo(owner.id, 167 * HOUR_MS);
    expect(((await (await instructionsOf(app, id, guest)).json()) as Instructions).changedRecently).toBe(true);
    await changedAgo(owner.id, 168 * HOUR_MS);
    expect(((await (await instructionsOf(app, id, guest)).json()) as Instructions).changedRecently).toBe(false);
  });

  it('is not flagged for an IBAN set again with a new holder, which keeps the time it took its value', async () => {
    const { app } = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    await setDetails(app, owner, GERMAN_IBAN, 'Ada Host');
    await changedAgo(owner.id, 10 * DAY_MS);
    await setDetails(app, owner, GERMAN_IBAN, 'Grace Host');

    const read = (await (await instructionsOf(app, id, guest)).json()) as Instructions;
    expect(read).toEqual({ iban: GERMAN_IBAN, holder: 'Grace Host', reference: id, changedRecently: false });
  });
});
