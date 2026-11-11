import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';
import { Service, serviceAnswering } from '../testing/notification-service';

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
const HOUSE_RULES = { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };

interface Account {
  id: string;
  email: string;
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

/** Starts the application, with its notices sent to `url`; it is stopped after the test unless it is stopped before. */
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
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

/** Signs up an account in `language` (when given), signs it in, and answers it. */
async function account(app: Application, email: string, roles: string[], language?: string): Promise<Account> {
  const body: Record<string, unknown> = { email, password: PASSWORD, roles };
  if (language !== undefined) body.language = language;
  const signedUp = await send(app, 'POST', '/accounts', body);
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, email, token };
}

async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await send(app, 'PUT', `/listings/${id}/house-rules`, HOUSE_RULES, owner.token)).status).toBe(200);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** Books a three-night stay of the listing from a fresh quote, `from` days from today, and answers the booking's id, expecting it to be made. */
async function bookingOf(app: Application, booker: Account, listingId: string, from = 10): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(from + 3), guests: 2 },
    booker.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const response = await send(app, 'POST', '/bookings', { quoteId }, booker.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** Starts a conversation of the traveller about the listing, and answers its id. */
async function startConversation(app: Application, guest: Account, listingId: string): Promise<string> {
  const response = await send(app, 'POST', '/conversations', { listingId, text: 'Hello' }, guest.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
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

describe('the language of a notice', () => {
  it('tells the host of a booking in the host’s language', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start(service.url);
    const owner = await account(app, 'host@example.com', ['host'], 'fr');
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const bookingId = await bookingOf(app, guest, await published(app, owner));

    await until(() => service.arrivals.length === 1);
    expect(service.arrivals[0].body).toEqual({
      id: expect.any(String),
      kind: 'booking-confirmed',
      hostId: owner.id,
      bookingId,
      lang: 'fr',
    });
  });

  it('tells the account of a message in the account’s language, not the writer’s', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start(service.url);
    const owner = await account(app, 'host@example.com', ['host'], 'ja');
    const guest = await account(app, 'guest@example.com', ['traveller'], 'de');
    const conversationId = await startConversation(app, guest, await published(app, owner));

    await until(() => service.arrivals.length === 1);
    expect(service.arrivals[0].body).toEqual({
      id: expect.any(String),
      kind: 'message',
      accountId: owner.id,
      conversationId,
      lang: 'ja',
    });
  });

  it('sends the email verification code in the account’s language, as it is when the code is asked for', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start(service.url);
    const ada = await account(app, 'ada@example.com', ['traveller'], 'pt-BR');

    expect((await send(app, 'POST', '/accounts/me/email/verify-request', undefined, ada.token)).status).toBe(202);
    await until(() => service.arrivals.length === 1);
    expect(service.arrivals[0].body).toEqual({
      id: expect.any(String),
      kind: 'email-verification',
      accountId: ada.id,
      email: 'ada@example.com',
      code: expect.stringMatching(/^\d{6}$/),
      lang: 'pt-BR',
    });
  });

  it('a notice not accepted is sent again in the language it arose with; a notice after the change has the new one', async () => {
    const service = await serviceFor(received => (received === 0 ? 'refuse' : 'accept'));
    const app = await start(service.url);
    const owner = await account(app, 'host@example.com', ['host'], 'fr');
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, owner);
    await bookingOf(app, guest, listingId);

    // Refused, and waiting to be sent again: the host changes its language meanwhile.
    await until(() => service.arrivals.length === 1);
    expect(service.arrivals[0].answered).toBe('refused');
    expect((await send(app, 'PUT', '/accounts/me/language', { language: 'ja' }, owner.token)).status).toBe(200);

    await until(() => service.arrivals.length === 2);
    expect(service.arrivals[1].answered).toBe('accepted');
    expect(service.arrivals[1].body).toEqual(service.arrivals[0].body);
    expect(service.arrivals[1].body.lang).toBe('fr');

    // A booking made after the change is told in the new language.
    await bookingOf(app, guest, listingId, 20);
    await until(() => service.arrivals.length === 3);
    expect(service.arrivals[2].body.lang).toBe('ja');
  });

  it('a notice still unsent when the application stops is sent after a restart in the language it arose with', async () => {
    const refusing = await serviceFor(() => 'refuse');
    const first = await createApplication({ databaseUrl, notifyUrl: refusing.url });
    await first.start(0);
    const owner = await (async () => {
      // The host's account and listing are made with the first application, which is stopped below.
      const signedUp = await send(first, 'POST', '/accounts', {
        email: 'host@example.com',
        password: PASSWORD,
        roles: ['host'],
        language: 'fr',
      });
      expect(signedUp.status).toBe(201);
      const signedIn = await send(first, 'POST', '/accounts/login', { email: 'host@example.com', password: PASSWORD });
      const { token } = (await signedIn.json()) as { token: string };
      return { id: ((await signedUp.json()) as { id: string }).id, email: 'host@example.com', token };
    })();
    const guest = await account(first, 'guest@example.com', ['traveller']);
    await bookingOf(first, guest, await published(first, owner));
    await until(() => refusing.arrivals.length === 1);
    await first.stop();

    // Restarted with a service that accepts, the host having changed its language meanwhile: the notice keeps 'fr'.
    const accepting = await serviceFor(() => 'accept');
    const second = await start(accepting.url);
    expect((await send(second, 'PUT', '/accounts/me/language', { language: 'ja' }, owner.token)).status).toBe(200);
    await until(() => accepting.arrivals.length === 1);
    expect(accepting.arrivals[0].body.lang).toBe('fr');
  });
});
