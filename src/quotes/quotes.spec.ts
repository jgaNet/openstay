import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

interface Quote {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  nights: number;
  lines: { label: string; for: string; amount: number }[];
  total: number;
  cancellationPolicy: string;
  validUntil: string;
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-quotes-'));
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  rmSync(directory, { recursive: true, force: true });
});

async function start(options: { databasePath?: string; quoteTtlSeconds?: number } = {}): Promise<Application> {
  const app = await createApplication({ databasePath: join(directory, 'openstay.db'), ...options });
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
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/** The date `days` after today, as `YYYY-MM-DD` in UTC. Negative counts go back. */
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

const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);
const traveller = (app: Application, email = 'traveller@example.com') => account(app, email, ['traveller']);

async function createListing(app: Application, owner: Account, body: unknown = DESCRIPTION): Promise<string> {
  const response = await send(app, 'POST', '/listings', body, owner.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** A published listing of the host, optionally with a tourist tax declared. */
async function published(app: Application, owner: Account, tax?: number): Promise<string> {
  const id = await createListing(app, owner);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  if (tax !== undefined) {
    const declared = await send(app, 'PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: tax }, owner.token);
    expect(declared.status).toBe(200);
  }
  return id;
}

/** Asks for a quote for a stay of ten nights from now, with the fields overridden as given. */
function ask(app: Application, asker: Account | undefined, body: Record<string, unknown>) {
  return send(
    app,
    'POST',
    '/quotes',
    { checkIn: daysFromToday(10), checkOut: daysFromToday(13), guests: 2, ...body },
    asker?.token,
  );
}

async function quoteOf(app: Application, asker: Account, listingId: string, body: Record<string, unknown> = {}) {
  const response = await ask(app, asker, { listingId, ...body });
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function read(app: Application, id: string, viewer?: Account): Promise<Response> {
  return send(app, 'GET', `/quotes/${id}`, undefined, viewer?.token);
}

describe('asking for a quote', () => {
  it('answers the id of the quote, which the traveller reads back in full', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 300);
    const response = await ask(app, guest, { listingId });
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };

    const quote = (await (await read(app, id, guest)).json()) as Quote;
    expect(quote).toEqual({
      id,
      listingId,
      checkIn: daysFromToday(10),
      checkOut: daysFromToday(13),
      guests: 2,
      nights: 3,
      lines: quote.lines,
      total: quote.total,
      cancellationPolicy: 'moderate',
      houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
      validUntil: quote.validUntil,
    });
  });

  it('names every euro: the nights, the cleaning fee, the tourist tax as external, and a platform share of zero', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 300);
    const id = await quoteOf(app, guest, listingId);

    const quote = (await (await read(app, id, guest)).json()) as Quote;
    expect(quote.lines).toEqual([
      { label: 'Nights', for: 'host', amount: 36000 },
      { label: 'Cleaning fee', for: 'host', amount: 2500 },
      { label: 'Tourist tax', for: 'external', amount: 1800 },
      { label: 'Platform share', for: 'platform', amount: 0 },
    ]);
    expect(quote.total).toBe(40300);
  });

  it('shows a tourist tax line of zero when the host has declared none', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await quoteOf(app, guest, await published(app, owner));

    const quote = (await (await read(app, id, guest)).json()) as Quote;
    expect(quote.lines[2]).toEqual({ label: 'Tourist tax', for: 'external', amount: 0 });
    expect(quote.total).toBe(36000 + 2500);
  });

  it('has exactly one platform line, and the total is the sum of the lines', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await quoteOf(app, guest, await published(app, owner, 125), { guests: 2 });

    const quote = (await (await read(app, id, guest)).json()) as Quote;
    expect(quote.lines.filter(line => line.for === 'platform')).toEqual([
      { label: 'Platform share', for: 'platform', amount: 0 },
    ]);
    expect(quote.total).toBe(quote.lines.reduce((sum, line) => sum + line.amount, 0));
  });

  it('shows the cancellation policy the listing has when the quote is made', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await createListing(app, owner, { ...DESCRIPTION, cancellationPolicy: 'strict' });
    await send(app, 'POST', `/listings/${listingId}/publish`, undefined, owner.token);
    const id = await quoteOf(app, guest, listingId);

    expect(((await (await read(app, id, guest)).json()) as Quote).cancellationPolicy).toBe('strict');
  });

  it('lets a host ask about a listing that is not their own', async () => {
    const app = await start();
    const owner = await host(app);
    const otherHost = await host(app, 'other-host@example.com');
    const listingId = await published(app, owner);
    expect((await ask(app, otherHost, { listingId })).status).toBe(201);
  });

  it('is valid for 1800 seconds when no time is set', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const before = Date.now();
    const id = await quoteOf(app, guest, listingId);
    const after = Date.now();

    const validUntil = Date.parse(((await (await read(app, id, guest)).json()) as Quote).validUntil);
    expect(validUntil).toBeGreaterThanOrEqual(before + 1800 * 1000);
    expect(validUntil).toBeLessThanOrEqual(after + 1800 * 1000);
  });

  it('is valid for QUOTE_TTL_SECONDS when that is set', async () => {
    const saved = process.env.QUOTE_TTL_SECONDS;
    process.env.QUOTE_TTL_SECONDS = '90';
    try {
      const app = await start({ quoteTtlSeconds: undefined });
      const owner = await host(app);
      const guest = await traveller(app);
      const listingId = await published(app, owner);
      const before = Date.now();
      const id = await quoteOf(app, guest, listingId);
      const after = Date.now();

      const validUntil = Date.parse(((await (await read(app, id, guest)).json()) as Quote).validUntil);
      expect(validUntil).toBeGreaterThanOrEqual(before + 90 * 1000);
      expect(validUntil).toBeLessThanOrEqual(after + 90 * 1000);
    } finally {
      if (saved === undefined) delete process.env.QUOTE_TTL_SECONDS;
      else process.env.QUOTE_TTL_SECONDS = saved;
    }
  });

  it('refuses a QUOTE_TTL_SECONDS that is not a whole number of seconds, at least 1', async () => {
    await expect(
      createApplication({ databasePath: join(directory, 'openstay.db'), quoteTtlSeconds: 0 }),
    ).rejects.toThrow('QUOTE_TTL_SECONDS');
    await expect(
      createApplication({ databasePath: join(directory, 'openstay.db'), quoteTtlSeconds: 1.5 }),
    ).rejects.toThrow('QUOTE_TTL_SECONDS');
  });

  it('answers 401 without a token, before looking at the body', async () => {
    const app = await start();
    expect((await send(app, 'POST', '/quotes', { listingId: 'x' })).status).toBe(401);
  });

  it('answers 400 for a body with a field missing or of the wrong type', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    expect((await send(app, 'POST', '/quotes', { listingId, checkIn: daysFromToday(10) }, guest.token)).status).toBe(
      400,
    );
    expect((await ask(app, guest, { listingId, guests: '2' })).status).toBe(400);
    expect((await ask(app, guest, { listingId, guests: 1.5 })).status).toBe(400);
  });
});

describe('refusing a quote', () => {
  it('refuses a listing the traveller may not see, a draft or a suspended one, as no such listing', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const draft = await createListing(app, owner);
    const suspended = await published(app, owner);
    await send(app, 'POST', `/listings/${suspended}/suspend`, undefined, owner.token);

    expect((await ask(app, guest, { listingId: draft })).status).toBe(404);
    expect((await ask(app, guest, { listingId: suspended })).status).toBe(404);
    expect((await ask(app, guest, { listingId: 'no-such-listing' })).status).toBe(404);
  });

  it('refuses the host of a listing that is not published, as not published', async () => {
    const app = await start();
    const owner = await host(app);
    const draft = await createListing(app, owner);

    const response = await ask(app, owner, { listingId: draft });
    expect(response.status).toBe(409);
    expect(((await response.json()) as { message: string }).message).toBe('the listing is not published');
  });

  it("refuses the listing's own host", async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    expect((await ask(app, owner, { listingId })).status).toBe(403);
  });

  it('refuses more guests than the listing takes', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    expect((await ask(app, guest, { listingId, guests: 3 })).status).toBe(422);
  });

  it('refuses fewer than one guest', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    expect((await ask(app, guest, { listingId, guests: 0 })).status).toBe(422);
  });

  it('refuses a check-in before today', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const response = await ask(app, guest, { listingId, checkIn: daysFromToday(-1), checkOut: daysFromToday(2) });
    expect(response.status).toBe(422);
  });

  it('accepts a check-in today', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const response = await ask(app, guest, { listingId, checkIn: daysFromToday(0), checkOut: daysFromToday(2) });
    expect(response.status).toBe(201);
  });

  it.each([
    ['a check-out on the check-in', (): [string, string] => [daysFromToday(10), daysFromToday(10)]],
    ['a check-out before the check-in', (): [string, string] => [daysFromToday(10), daysFromToday(9)]],
    ['a date that is not a real day', (): [string, string] => ['2099-02-30', daysFromToday(20)]],
  ])('refuses %s', async (_, dates) => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const [checkIn, checkOut] = dates();
    expect((await ask(app, guest, { listingId, checkIn, checkOut })).status).toBe(422);
  });

  it('refuses a stay in which one of the nights is blocked, and allows one that avoids it', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const blocked = await send(
      app,
      'POST',
      `/listings/${listingId}/block`,
      { from: daysFromToday(11), to: daysFromToday(12) },
      owner.token,
    );
    expect(blocked.status).toBe(200);

    const refused = await ask(app, guest, { listingId });
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { message: string }).message).toBe('one of the nights cannot be booked');

    expect((await ask(app, guest, { listingId, checkIn: daysFromToday(12), checkOut: daysFromToday(14) })).status).toBe(
      201,
    );
  });

  it('refuses a stay shorter or longer than the listing takes, and allows one within it', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const limits = await send(
      app,
      'PUT',
      `/listings/${listingId}/stay-limits`,
      { minNights: 3, maxNights: 5 },
      owner.token,
    );
    expect(limits.status).toBe(200);

    const short = { checkIn: daysFromToday(10), checkOut: daysFromToday(12) };
    const long = { checkIn: daysFromToday(10), checkOut: daysFromToday(16) };
    const fits = { checkIn: daysFromToday(10), checkOut: daysFromToday(13) };
    expect((await ask(app, guest, { listingId, ...short })).status).toBe(422);
    expect((await ask(app, guest, { listingId, ...long })).status).toBe(422);
    expect((await ask(app, guest, { listingId, ...fits })).status).toBe(201);
  });
});

describe('reading a quote', () => {
  it('is read by the traveller who asked, and by no one else', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const other = await traveller(app, 'other@example.com');
    const id = await quoteOf(app, guest, await published(app, owner));

    expect((await read(app, id, guest)).status).toBe(200);
    expect((await read(app, id, other)).status).toBe(404);
    expect((await read(app, id, owner)).status).toBe(404);
    expect((await read(app, id)).status).toBe(401);
  });

  it('answers 404 for a quote that does not exist', async () => {
    const app = await start();
    const guest = await traveller(app);
    expect((await read(app, 'no-such-quote', guest)).status).toBe(404);
  });

  it('keeps a quote as it was, when the host changes the price, the fee, the tax or the policy afterwards', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 300);
    const id = await quoteOf(app, guest, listingId);
    const given = await (await read(app, id, guest)).json();

    const replaced = await send(
      app,
      'PUT',
      `/listings/${listingId}`,
      { ...DESCRIPTION, nightlyPrice: 99900, cleaningFee: 9000, cancellationPolicy: 'strict' },
      owner.token,
    );
    expect(replaced.status).toBe(200);
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/tourist-tax`, { perGuestPerNight: 900 }, owner.token)).status,
    ).toBe(200);

    expect(await (await read(app, id, guest)).json()).toEqual(given);

    // A quote made now shows the new terms, so the change did happen.
    const later = (await (await read(app, await quoteOf(app, guest, listingId), guest)).json()) as Quote;
    expect(later.cancellationPolicy).toBe('strict');
    expect(later.lines.map(line => line.amount)).toEqual([299700, 9000, 5400, 0]);
  });

  it('is still read back after the application restarts', async () => {
    const first = await start();
    const owner = await host(first);
    const guest = await traveller(first);
    const id = await quoteOf(first, guest, await published(first, owner, 300));
    const given = await (await read(first, id, guest)).json();
    await first.stop();
    started.splice(started.indexOf(first), 1);

    const second = await start();
    expect(await (await read(second, id, guest)).json()).toEqual(given);
  });
});
