import { createApplication, Application } from '../app';
import { DAY_MS } from '../dates';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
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
  email: string;
  token: string;
}

interface NightPrice {
  date: string;
  nightlyPrice: number;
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

async function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = {};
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
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, email, token };
}

const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);
const traveller = (app: Application, email = 'traveller@example.com') => account(app, email, ['traveller']);

async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

async function setPrices(app: Application, id: string, prices: unknown, token?: string) {
  return send(app, 'PUT', `/listings/${id}/prices`, { prices }, token);
}

async function pricesOf(app: Application, id: string, from: string, to: string): Promise<NightPrice[]> {
  const response = await send(app, 'GET', `/listings/${id}/prices?from=${from}&to=${to}`);
  expect(response.status).toBe(200);
  return (await response.json()) as NightPrice[];
}

/** The nights of `from` up to `to` (day offsets from today), each at `nightlyPrice` unless a season sets it. */
function nights(from: number, to: number, nightlyPrice: number, seasons: Record<number, number> = {}): NightPrice[] {
  const result: NightPrice[] = [];
  for (let night = from; night < to; night++) {
    result.push({ date: daysFromToday(night), nightlyPrice: seasons[night] ?? nightlyPrice });
  }
  return result;
}

describe('setting many nights at once', () => {
  it('sets the nightly price of each night given, and answers them in the order given', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    const response = await setPrices(
      app,
      id,
      [
        { date: daysFromToday(12), nightlyPrice: 30000 },
        { date: daysFromToday(10), nightlyPrice: 20000 },
      ],
      owner.token,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([
      { date: daysFromToday(12), nightlyPrice: 30000 },
      { date: daysFromToday(10), nightlyPrice: 20000 },
    ]);
    expect(await pricesOf(app, id, daysFromToday(10), daysFromToday(13))).toEqual(
      nights(10, 13, 12000, { 10: 20000, 12: 30000 }),
    );
  });

  it('replaces an earlier season on a night given, and leaves the nights not given as they were', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await setPrices(app, id, [{ date: daysFromToday(10), nightlyPrice: 20000 }], owner.token);
    await setPrices(app, id, [{ date: daysFromToday(11), nightlyPrice: 35000 }], owner.token);

    expect(await pricesOf(app, id, daysFromToday(10), daysFromToday(13))).toEqual(
      nights(10, 13, 12000, { 10: 20000, 11: 35000 }),
    );
  });

  it('accepts the night of today and refuses the night before it, as the bound of the nights', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    expect((await setPrices(app, id, [{ date: daysFromToday(0), nightlyPrice: 15000 }], owner.token)).status).toBe(200);
    expect((await setPrices(app, id, [{ date: daysFromToday(-1), nightlyPrice: 15000 }], owner.token)).status).toBe(
      422,
    );
  });

  it('accepts 366 nights and refuses 367', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    const many = (count: number) =>
      Array.from({ length: count }, (_, night) => ({ date: daysFromToday(night), nightlyPrice: 15000 }));

    const longest = await setPrices(app, id, many(366), owner.token);
    expect(longest.status).toBe(200);
    expect(await longest.json()).toHaveLength(366);
    expect((await setPrices(app, id, many(367), owner.token)).status).toBe(422);
  });

  it('accepts a price of exactly 100 cents', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    expect((await setPrices(app, id, [{ date: daysFromToday(10), nightlyPrice: 100 }], owner.token)).status).toBe(200);
    expect(await pricesOf(app, id, daysFromToday(10), daysFromToday(11))).toEqual([
      { date: daysFromToday(10), nightlyPrice: 100 },
    ]);
  });
});

describe('the all-or-nothing rule of a bulk price change', () => {
  it.each([
    ['an empty list', () => []],
    [
      'a night given twice',
      () => [
        { date: daysFromToday(10), nightlyPrice: 20000 },
        { date: daysFromToday(11), nightlyPrice: 21000 },
        { date: daysFromToday(10), nightlyPrice: 22000 },
      ],
    ],
    [
      'a night before today',
      () => [
        { date: daysFromToday(10), nightlyPrice: 20000 },
        { date: daysFromToday(-1), nightlyPrice: 21000 },
      ],
    ],
    [
      'a price below 100 cents',
      () => [
        { date: daysFromToday(10), nightlyPrice: 20000 },
        { date: daysFromToday(11), nightlyPrice: 99 },
      ],
    ],
    [
      'a date that is not real',
      () => [
        { date: daysFromToday(10), nightlyPrice: 20000 },
        { date: '2031-02-30', nightlyPrice: 21000 },
      ],
    ],
    [
      'a date that is not YYYY-MM-DD',
      () => [
        { date: daysFromToday(10), nightlyPrice: 20000 },
        { date: '01/08/2031', nightlyPrice: 21000 },
      ],
    ],
  ])('refuses %s with 422, and sets no night', async (_, prices) => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    expect((await setPrices(app, id, prices(), owner.token)).status).toBe(422);
    expect(await pricesOf(app, id, daysFromToday(10), daysFromToday(12))).toEqual(nights(10, 12, 12000));
  });

  it('answers 400 for a body missing its list, a night missing a field, or a price sent as text', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    expect((await send(app, 'PUT', `/listings/${id}/prices`, { nights: [] }, owner.token)).status).toBe(400);
    expect((await setPrices(app, id, [{ date: daysFromToday(10) }], owner.token)).status).toBe(400);
    expect((await setPrices(app, id, [{ date: daysFromToday(10), nightlyPrice: '20000' }], owner.token)).status).toBe(
      400,
    );
    expect((await setPrices(app, id, [{ date: daysFromToday(10), nightlyPrice: 150.5 }], owner.token)).status).toBe(
      400,
    );
    expect(await pricesOf(app, id, daysFromToday(10), daysFromToday(11))).toEqual(nights(10, 11, 12000));
  });
});

describe('who may set many nights at once', () => {
  it('lets the host, and a manager of its organisation, set the prices, and no one else', async () => {
    const app = await start();
    const owner = await host(app);
    const manager = await host(app, 'manager@example.com');
    const viewer = await host(app, 'viewer@example.com');
    const other = await host(app, 'other@example.com');
    const guest = await traveller(app);
    const id = await published(app, owner);

    const created = await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, owner.token);
    const orgId = ((await created.json()) as { id: string }).id;
    for (const [member, role] of [
      [manager, 'manager'],
      [viewer, 'viewer'],
    ] as const) {
      expect(
        (await send(app, 'POST', `/organisations/${orgId}/members`, { email: member.email, role }, owner.token)).status,
      ).toBe(201);
    }
    expect(
      (await send(app, 'POST', `/listings/${id}/move-to-organisation`, { organisationId: orgId }, owner.token)).status,
    ).toBe(200);

    const prices = [{ date: daysFromToday(10), nightlyPrice: 20000 }];
    expect((await setPrices(app, id, prices, viewer.token)).status).toBe(403);
    expect((await setPrices(app, id, prices, other.token)).status).toBe(403);
    expect((await setPrices(app, id, prices, guest.token)).status).toBe(403);
    expect((await setPrices(app, id, prices)).status).toBe(401);
    expect((await setPrices(app, id, prices, manager.token)).status).toBe(200);
    expect((await setPrices(app, id, [{ date: daysFromToday(11), nightlyPrice: 21000 }], owner.token)).status).toBe(
      200,
    );
    expect(await pricesOf(app, id, daysFromToday(10), daysFromToday(12))).toEqual(
      nights(10, 12, 12000, { 10: 20000, 11: 21000 }),
    );
  });

  it('answers 404 to an account that cannot see a draft listing of another host', async () => {
    const app = await start();
    const owner = await host(app);
    const other = await host(app, 'other@example.com');
    const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
    const id = ((await created.json()) as { id: string }).id;

    expect((await setPrices(app, id, [{ date: daysFromToday(10), nightlyPrice: 20000 }], other.token)).status).toBe(
      404,
    );
  });

  it('answers 404 for a listing that does not exist', async () => {
    const app = await start();
    const owner = await host(app);

    expect(
      (
        await setPrices(
          app,
          '00000000-0000-4000-8000-000000000000',
          [{ date: daysFromToday(10), nightlyPrice: 20000 }],
          owner.token,
        )
      ).status,
    ).toBe(404);
  });

  it('refuses a change to an archived listing with 409, and sets no night', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    expect((await send(app, 'POST', `/listings/${id}/archive`, undefined, owner.token)).status).toBe(200);

    expect((await setPrices(app, id, [{ date: daysFromToday(10), nightlyPrice: 20000 }], owner.token)).status).toBe(
      409,
    );
    // An archived listing is seen by its host only, so its prices are read as the host.
    const read = await send(
      app,
      'GET',
      `/listings/${id}/prices?from=${daysFromToday(10)}&to=${daysFromToday(11)}`,
      undefined,
      owner.token,
    );
    expect(await read.json()).toEqual(nights(10, 11, 12000));
  });
});

describe('the prices of quotes and bookings already given', () => {
  it('keep the price they were given when the nights change afterwards', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await published(app, owner);
    const quoted = await send(
      app,
      'POST',
      '/quotes',
      { listingId: id, checkIn: daysFromToday(40), checkOut: daysFromToday(42), guests: 2 },
      guest.token,
    );
    expect(quoted.status).toBe(201);
    const quoteId = ((await quoted.json()) as { id: string }).id;
    const before = (await (await send(app, 'GET', `/quotes/${quoteId}`, undefined, guest.token)).json()) as {
      total: number;
    };

    expect(
      (
        await setPrices(
          app,
          id,
          [
            { date: daysFromToday(40), nightlyPrice: 90000 },
            { date: daysFromToday(41), nightlyPrice: 90000 },
          ],
          owner.token,
        )
      ).status,
    ).toBe(200);

    const after = (await (await send(app, 'GET', `/quotes/${quoteId}`, undefined, guest.token)).json()) as {
      total: number;
    };
    expect(after.total).toBe(before.total);
  });
});
