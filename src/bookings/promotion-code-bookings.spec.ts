import { DAY_MS } from '../dates';
import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

interface Account {
  id: string;
  token: string;
}

interface PromotionCodeRow {
  code: string;
  uses: number;
  usesLeft: number;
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

async function send(
  app: Application,
  method: string,
  path: string,
  body?: unknown,
  token?: string,
  extraHeaders: Record<string, string> = {},
) {
  const headers: Record<string, string> = { ...extraHeaders };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return fetch(`${app.address}/${app.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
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
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

const host = (app: Application) => account(app, 'host@example.com', ['host']);
const traveller = (app: Application) => account(app, 'traveller@example.com', ['traveller']);

/** A published listing of the host, with a weekly discount of 10 per cent; answers its id. */
async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  expect(
    (await send(app, 'PUT', `/listings/${id}/discounts`, { weeklyPercent: 10, monthlyPercent: 20 }, owner.token))
      .status,
  ).toBe(200);
  return id;
}

async function giveCode(
  app: Application,
  owner: Account,
  listingId: string,
  code: string,
  percent: number,
  uses: number,
) {
  const response = await send(app, 'POST', `/listings/${listingId}/codes`, { code, percent, uses }, owner.token);
  expect(response.status).toBe(201);
}

async function codesOf(app: Application, owner: Account, listingId: string): Promise<PromotionCodeRow[]> {
  const response = await send(app, 'GET', `/listings/${listingId}/codes`, undefined, owner.token);
  expect(response.status).toBe(200);
  return (await response.json()) as PromotionCodeRow[];
}

/** The id of a quote for `nights` nights, from `daysAhead` days after today, asked with `code` when given. */
async function quoteIdOf(
  app: Application,
  asker: Account,
  listingId: string,
  nights: number,
  code?: string,
  daysAhead = 10,
): Promise<string> {
  const response = await send(
    app,
    'POST',
    '/quotes',
    {
      listingId,
      checkIn: daysFromToday(daysAhead),
      checkOut: daysFromToday(daysAhead + nights),
      guests: 2,
      ...(code === undefined ? {} : { code }),
    },
    asker.token,
  );
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** Books a quote, checked to be booked: the booking's id. */
async function bookingOf(app: Application, booker: Account, quoteId: string): Promise<string> {
  const response = await send(app, 'POST', '/bookings', { quoteId }, booker.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

describe('the uses of a promotion code', () => {
  it('takes one use for a booking made from a quote that applied the code', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await giveCode(app, owner, listingId, 'SUMMER26', 15, 2);

    // 7 nights, so the weekly discount is the one of the stay unless the code's 15 per cent is larger: it is.
    await bookingOf(app, guest, await quoteIdOf(app, guest, listingId, 7, 'SUMMER26'));

    expect(await codesOf(app, owner, listingId)).toEqual([expect.objectContaining({ code: 'SUMMER26', usesLeft: 1 })]);
  });

  it('takes no use for a quote that did not apply its code, as the discount it gives is another one', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await giveCode(app, owner, listingId, 'SUMMER26', 5, 3);

    await bookingOf(app, guest, await quoteIdOf(app, guest, listingId, 7, 'SUMMER26'));

    expect(await codesOf(app, owner, listingId)).toEqual([expect.objectContaining({ code: 'SUMMER26', usesLeft: 3 })]);
  });

  it('takes no use for a quote made without the code, even when the code has uses left', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await giveCode(app, owner, listingId, 'SUMMER26', 15, 2);

    await bookingOf(app, guest, await quoteIdOf(app, guest, listingId, 7));

    expect(await codesOf(app, owner, listingId)).toEqual([expect.objectContaining({ code: 'SUMMER26', usesLeft: 2 })]);
  });

  it('takes one use once for a booking repeated with its Idempotency-Key', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await giveCode(app, owner, listingId, 'SUMMER26', 10, 2);
    const quoteId = await quoteIdOf(app, guest, listingId, 2, 'SUMMER26');

    const first = await send(app, 'POST', '/bookings', { quoteId }, guest.token, { 'idempotency-key': 'trip-1' });
    const again = await send(app, 'POST', '/bookings', { quoteId }, guest.token, { 'idempotency-key': 'trip-1' });
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);

    expect(await codesOf(app, owner, listingId)).toEqual([expect.objectContaining({ code: 'SUMMER26', usesLeft: 1 })]);
  });

  it('is taken once by the last use, so of two bookings made at once, one is refused', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await giveCode(app, owner, listingId, 'LASTONE', 10, 1);
    // Two quotes with the code, for two different stays, both made while the code has its one use.
    const first = await quoteIdOf(app, guest, listingId, 2, 'LASTONE', 10);
    const second = await quoteIdOf(app, guest, listingId, 2, 'LASTONE', 20);

    const [a, b] = await Promise.all([
      send(app, 'POST', '/bookings', { quoteId: first }, guest.token),
      send(app, 'POST', '/bookings', { quoteId: second }, guest.token),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([201, 409]);
    const refused = a.status === 409 ? a : b;
    expect(((await refused.json()) as { message: string }).message).toBe('the code has no uses left');

    expect(await codesOf(app, owner, listingId)).toEqual([expect.objectContaining({ code: 'LASTONE', usesLeft: 0 })]);
  });

  it('is not given back by a cancellation of the booking it was taken by', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await giveCode(app, owner, listingId, 'SUMMER26', 10, 1);
    const bookingId = await bookingOf(app, guest, await quoteIdOf(app, guest, listingId, 2, 'SUMMER26'));

    const cancelled = await send(app, 'POST', `/bookings/${bookingId}/cancel`, undefined, guest.token);
    expect(cancelled.status).toBe(200);

    expect(await codesOf(app, owner, listingId)).toEqual([expect.objectContaining({ code: 'SUMMER26', usesLeft: 0 })]);
  });
});
