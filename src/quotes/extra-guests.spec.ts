import { DAY_MS } from '../dates';
import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 6,
  nightlyPrice: 10000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

interface Account {
  id: string;
  email: string;
  token: string;
}

interface Line {
  label: string;
  for: string;
  amount: number;
}

interface Quote {
  lines: Line[];
  total: number;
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
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function dayFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  const { token } = (await signedIn.json()) as { token: string };
  return { id, email, token };
}

async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

const declare = (app: Application, id: string, body: unknown, token?: string) =>
  send(app, 'PUT', `/listings/${id}/extra-guests`, body, token);

async function quote(app: Application, asker: Account, listingId: string, nights: number, guests: number) {
  const response = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: dayFromToday(10), checkOut: dayFromToday(10 + nights), guests },
    asker.token,
  );
  expect(response.status).toBe(201);
  const { id } = (await response.json()) as { id: string };
  const read = await send(app, 'GET', `/quotes/${id}`, undefined, asker.token);
  return (await read.json()) as Quote;
}

const extraLines = (q: Quote) => q.lines.filter(line => line.label === 'Extra guests');

describe('the extra guest fee of a listing', () => {
  it('is null until set, then set by the host and read on the listing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await published(app, owner);
    const read = async () =>
      ((await (await send(app, 'GET', `/listings/${id}`, undefined, owner.token)).json()) as { extraGuests: unknown })
        .extraGuests;
    expect(await read()).toBeNull();

    expect((await declare(app, id, { fromGuests: 2, perGuestPerNight: 1500 }, owner.token)).status).toBe(200);
    expect(await read()).toEqual({ fromGuests: 2, perGuestPerNight: 1500 });
    expect((await declare(app, id, { fromGuests: 20, perGuestPerNight: 0 }, owner.token)).status).toBe(200);
    expect(await read()).toEqual({ fromGuests: 20, perGuestPerNight: 0 });
  });

  it.each([
    { fromGuests: 0, perGuestPerNight: 100 },
    { fromGuests: 21, perGuestPerNight: 100 },
    { fromGuests: 2, perGuestPerNight: -1 },
  ])('refuses out-of-range values (422): %j', async body => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await published(app, owner);
    await declare(app, id, { fromGuests: 2, perGuestPerNight: 500 }, owner.token);
    expect((await declare(app, id, body, owner.token)).status).toBe(422);
    const listing = (await (await send(app, 'GET', `/listings/${id}`, undefined, owner.token)).json()) as {
      extraGuests: unknown;
    };
    expect(listing.extraGuests).toEqual({ fromGuests: 2, perGuestPerNight: 500 });
  });

  it.each([{ fromGuests: 2.5, perGuestPerNight: 1 }, { fromGuests: '2', perGuestPerNight: 1 }, { fromGuests: 2 }])(
    'refuses a malformed body (400): %j',
    async body => {
      const app = await start();
      const owner = await account(app, 'host@example.com', ['host']);
      const id = await published(app, owner);
      expect((await declare(app, id, body, owner.token)).status).toBe(400);
    },
  );

  it('is refused for a traveller, another host and a signed-out caller', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const other = await account(app, 'other@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await published(app, owner);
    const body = { fromGuests: 2, perGuestPerNight: 100 };
    expect((await declare(app, id, body)).status).toBe(401);
    expect((await declare(app, id, body, guest.token)).status).toBeGreaterThanOrEqual(403);
    expect((await declare(app, id, body, other.token)).status).toBeGreaterThanOrEqual(403);
    expect((await declare(app, id, body, other.token)).status).toBeLessThan(500);
  });

  it('may be set by a manager of the listing organisation, not by a viewer', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const manager = await account(app, 'manager@example.com', ['host']);
    const viewer = await account(app, 'viewer@example.com', ['host']);
    const id = await published(app, owner);
    const org = (await (await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, owner.token)).json()) as {
      id: string;
    };
    for (const [member, role] of [
      [manager, 'manager'],
      [viewer, 'viewer'],
    ] as const) {
      const added = await send(
        app,
        'POST',
        `/organisations/${org.id}/members`,
        { email: member.email, role },
        owner.token,
      );
      expect(added.status).toBe(201);
    }
    const moved = await send(
      app,
      'POST',
      `/listings/${id}/move-to-organisation`,
      { organisationId: org.id },
      owner.token,
    );
    expect(moved.status).toBe(200);

    const body = { fromGuests: 2, perGuestPerNight: 100 };
    expect((await declare(app, id, body, manager.token)).status).toBe(200);
    const refused = await declare(app, id, body, viewer.token);
    expect(refused.status).toBe(403);
  });
});

describe('the extra guest line of a quote', () => {
  it('is the extra guests times the nights times the fee, for the host, and counted in the total', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await published(app, owner);
    await declare(app, id, { fromGuests: 2, perGuestPerNight: 1500 }, owner.token);

    const q = await quote(app, guest, id, 3, 4);
    expect(extraLines(q)).toEqual([{ label: 'Extra guests', for: 'host', amount: 2 * 3 * 1500 }]);
    expect(q.total).toBe(3 * 10000 + 2500 + 9000);
  });

  it('is not discounted by a longer-stay discount', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await published(app, owner);
    await declare(app, id, { fromGuests: 2, perGuestPerNight: 1000 }, owner.token);
    await send(app, 'PUT', `/listings/${id}/discounts`, { weeklyPercent: 10, monthlyPercent: 20 }, owner.token);

    const q = await quote(app, guest, id, 7, 3);
    expect(extraLines(q)[0].amount).toBe(7000);
    expect(q.lines.find(line => line.label === 'Weekly discount')?.amount).toBe(-7000);
  });

  it.each([
    ['fewer guests than fromGuests', { fromGuests: 3, perGuestPerNight: 1000 }, 2],
    ['exactly fromGuests', { fromGuests: 2, perGuestPerNight: 1000 }, 2],
    ['a fee of 0', { fromGuests: 1, perGuestPerNight: 0 }, 4],
  ])('is absent for %s', async (_name, fee, guests) => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await published(app, owner);
    await declare(app, id, fee, owner.token);
    expect(extraLines(await quote(app, guest, id, 2, guests))).toEqual([]);
  });

  it('is absent when no fee was set, and a quote already given keeps what it showed', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await published(app, owner);
    expect(extraLines(await quote(app, guest, id, 2, 4))).toEqual([]);

    const before = await send(
      app,
      'POST',
      '/quotes',
      { listingId: id, checkIn: dayFromToday(10), checkOut: dayFromToday(12), guests: 4 },
      guest.token,
    );
    const { id: quoteId } = (await before.json()) as { id: string };
    await declare(app, id, { fromGuests: 1, perGuestPerNight: 1000 }, owner.token);
    const read = (await (await send(app, 'GET', `/quotes/${quoteId}`, undefined, guest.token)).json()) as Quote;
    expect(extraLines(read)).toEqual([]);
    expect(extraLines(await quote(app, guest, id, 2, 4))).toHaveLength(1);
  });
});
