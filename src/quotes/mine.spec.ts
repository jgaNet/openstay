import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApplication, Application } from '../app';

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

interface Account {
  id: string;
  token: string;
}

interface QuoteEntry {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  total: number;
  validUntil: string;
  valid: boolean;
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-quotes-mine-'));
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  rmSync(directory, { recursive: true, force: true });
});

const databasePath = () => join(directory, 'openstay.db');

async function start(): Promise<Application> {
  const app = await createApplication({ databasePath: databasePath() });
  await app.start(0);
  started.push(app);
  return app;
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

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

/** A published listing of the host, which quotes can be asked for. */
async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

async function quoteOf(app: Application, listingId: string, traveller: Account, from: number, to: number) {
  const response = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    traveller.token,
  );
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function mine(app: Application, traveller: Account): Promise<QuoteEntry[]> {
  const response = await send(app, 'GET', '/quotes/mine', undefined, traveller.token);
  expect(response.status).toBe(200);
  return (await response.json()) as QuoteEntry[];
}

describe("a traveller's quotes", () => {
  it('lists each quote with its stay, total, validUntil and that it is valid, the most recent first', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const first = await quoteOf(app, listingId, guest, 10, 13);
    const second = await quoteOf(app, listingId, guest, 20, 24);
    const third = await quoteOf(app, listingId, guest, 30, 32);

    const quotes = await mine(app, guest);
    expect(quotes.map(quote => quote.id)).toEqual([third, second, first]);

    const read = await send(app, 'GET', `/quotes/${second}`, undefined, guest.token);
    const quote = (await read.json()) as { validUntil: string; total: number };
    expect(quotes[1]).toEqual({
      id: second,
      listingId,
      checkIn: daysFromToday(20),
      checkOut: daysFromToday(24),
      guests: 2,
      total: quote.total,
      validUntil: quote.validUntil,
      valid: true,
    });
    // Four nights at 12000, and the cleaning fee.
    expect(quotes[1].total).toBe(50500);
  });

  it('reads a quote as not valid once its validUntil has passed', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const id = await quoteOf(app, listingId, guest, 10, 13);
    expect((await mine(app, guest))[0].valid).toBe(true);

    const database = new DatabaseSync(databasePath());
    database
      .prepare('UPDATE quotes SET valid_until = ? WHERE id = ?')
      .run(new Date(Date.now() - 60_000).toISOString(), id);
    database.close();

    expect(await mine(app, guest)).toEqual([expect.objectContaining({ id, valid: false })]);
  });

  it('keeps a booked quote valid while its validUntil has not passed, booked or not', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const id = await quoteOf(app, listingId, guest, 10, 13);
    const booked = await send(app, 'POST', '/bookings', { quoteId: id }, guest.token);
    expect(booked.status).toBe(201);

    expect(await mine(app, guest)).toEqual([expect.objectContaining({ id, valid: true })]);
  });

  it('lists only the quotes its traveller asked for: a stranger sees none of them, and a new traveller has none', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stranger = await account(app, 'stranger@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const id = await quoteOf(app, listingId, guest, 10, 13);

    expect((await mine(app, guest)).map(quote => quote.id)).toEqual([id]);
    expect(await mine(app, stranger)).toEqual([]);
  });

  it('refuses without a signed-in account', async () => {
    const app = await start();
    expect((await send(app, 'GET', '/quotes/mine')).status).toBe(401);
  });
});
