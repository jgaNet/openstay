import { Application, createApplication } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const ADMIN = 'admin@example.com';
const DAY_MS = 86_400_000;
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

interface Account {
  id: string;
  token: string;
}

interface Line {
  label: string;
  for: string;
  amount: number;
}

interface Stay {
  id: string;
  children: number;
  total: number;
  lines: Line[];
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
  const app = await createApplication({ databaseUrl, adminEmails: ADMIN, paymentProviderUrl: undefined });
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

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

const daysFromToday = (days: number) =>
  new Date(Math.floor(Date.now() / DAY_MS) * DAY_MS + days * DAY_MS).toISOString().slice(0, 10);

/** A published listing of the host in `city` and `country`, with the host's tourist tax per guest and night. */
async function published(
  app: Application,
  owner: Account,
  { city = DESCRIPTION.city, country, touristTax = 0 }: { city?: string; country?: string; touristTax?: number } = {},
): Promise<string> {
  const created = await send(
    app,
    'POST',
    '/listings',
    { ...DESCRIPTION, city, ...(country ? { country } : {}) },
    owner.token,
  );
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect(
    (await send(app, 'PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: touristTax }, owner.token)).status,
  ).toBe(200);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** The administrator of `app`, signed up once for it. */
const administrators = new WeakMap<Application, Account>();
async function adminOf(app: Application): Promise<Account> {
  let admin = administrators.get(app);
  if (admin === undefined) {
    admin = await account(app, ADMIN, ['traveller']);
    administrators.set(app, admin);
  }
  return admin;
}

async function setRule(app: Application, rule: unknown, city = DESCRIPTION.city): Promise<void> {
  const admin = await adminOf(app);
  expect(
    (await send(app, 'PUT', `/admin/cities/${encodeURIComponent(city)}/tourist-tax`, rule, admin.token)).status,
  ).toBe(200);
}

/** A quote for a stay of `nights` nights from `checkIn` days from today, with `guests` guests of whom `children` are children. */
async function quoteOf(
  app: Application,
  traveller: Account,
  listingId: string,
  {
    guests = 2,
    children,
    checkIn = 1,
    nights = 1,
  }: { guests?: number; children?: number; checkIn?: number; nights?: number } = {},
): Promise<Response> {
  const body: Record<string, unknown> = {
    listingId,
    checkIn: daysFromToday(checkIn),
    checkOut: daysFromToday(checkIn + nights),
    guests,
  };
  if (children !== undefined) body.children = children;
  return send(app, 'POST', '/quotes', body, traveller.token);
}

async function quoted(
  app: Application,
  traveller: Account,
  listingId: string,
  options?: Parameters<typeof quoteOf>[3],
) {
  const response = await quoteOf(app, traveller, listingId, options);
  expect(response.status).toBe(201);
  const { id } = (await response.json()) as { id: string };
  const read = await send(app, 'GET', `/quotes/${id}`, undefined, traveller.token);
  expect(read.status).toBe(200);
  return (await read.json()) as Stay;
}

/** The tourist tax line of a stay, as its amount. */
function taxOf(stay: Stay): number {
  const line = stay.lines.find(entry => entry.label === 'Tourist tax');
  expect(line).toBeDefined();
  expect(line!.for).toBe('external');
  return line!.amount;
}

describe('a quote under a city rule', () => {
  it('prices the example of the request: 12 000 a night, 3 guests of whom 1 child, 5 %, a cap of 250 gives 400', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, owner, { touristTax: 9999 });
    await setRule(app, { kind: 'percent', percent: 5, capPerGuestNight: 250, childrenUnder: 12 });

    const stay = await quoted(app, traveller, listingId, { guests: 3, children: 1 });

    expect(stay.children).toBe(1);
    expect(stay.lines).toEqual([
      { label: 'Nights', for: 'host', amount: 12000 },
      { label: 'Cleaning fee', for: 'host', amount: 2500 },
      { label: 'Tourist tax', for: 'external', amount: 400 },
      { label: 'Platform share', for: 'platform', amount: 0 },
    ]);
    expect(stay.total).toBe(12000 + 2500 + 400);
  });

  it('charges the taxable guests a night for a per-guest-night rule, the children exempt, and the total is the sum of the lines', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, owner);
    await setRule(app, { kind: 'per-guest-night', amount: 300, childrenUnder: 12 });

    const stay = await quoted(app, traveller, listingId, { guests: 2, children: 1, nights: 3 });

    expect(taxOf(stay)).toBe(1 * 3 * 300);
    expect(stay.lines.filter(line => line.for === 'external')).toHaveLength(1);
    expect(stay.total).toBe(stay.lines.reduce((sum, line) => sum + line.amount, 0));
  });

  it('taxes every guest when the rule exempts nobody, whatever the children given', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, owner);
    await setRule(app, { kind: 'per-guest-night', amount: 300, childrenUnder: null });

    const stay = await quoted(app, traveller, listingId, { guests: 2, children: 2, nights: 2 });

    expect(stay.children).toBe(2);
    expect(taxOf(stay)).toBe(2 * 2 * 300);
  });

  it('is the same as before the rule when the city has none, the children changing nothing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, owner, { touristTax: 200 });

    const withChild = await quoted(app, traveller, listingId, { guests: 2, children: 1, nights: 3 });
    const without = await quoted(app, traveller, listingId, { guests: 2, nights: 3 });

    expect(taxOf(withChild)).toBe(2 * 3 * 200);
    expect(taxOf(without)).toBe(2 * 3 * 200);
    expect(withChild.children).toBe(1);
    expect(without.children).toBe(0);
  });

  it('prices by the city rule in place of the host figure, in any case of the city name', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, owner, { city: 'SAINT MALO', touristTax: 900 });
    await setRule(app, { kind: 'per-guest-night', amount: 100, childrenUnder: null }, 'saint malo');

    const stay = await quoted(app, traveller, listingId, { guests: 2, nights: 2 });

    expect(taxOf(stay)).toBe(2 * 2 * 100);
  });

  it('prices a listing in another country by the rule of its city', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, owner, { country: 'PT', touristTax: 900 });
    await setRule(app, { kind: 'per-guest-night', amount: 100, childrenUnder: null });

    expect(taxOf(await quoted(app, traveller, listingId, { guests: 2 }))).toBe(2 * 1 * 100);
  });

  it('keeps the tax of a quote made before the rule, and the rule applies to the quotes made after it', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, owner, { touristTax: 200 });
    const before = await quoted(app, traveller, listingId, { guests: 2, nights: 3 });

    await setRule(app, { kind: 'per-guest-night', amount: 300, childrenUnder: null });
    const after = await quoted(app, traveller, listingId, { guests: 2, nights: 3 });
    const reread = await quoted(app, traveller, listingId, { guests: 2, nights: 3 });

    expect(taxOf(before)).toBe(2 * 3 * 200);
    expect(taxOf(after)).toBe(2 * 3 * 300);
    expect(taxOf(reread)).toBe(2 * 3 * 300);
    const again = (await (await send(app, 'GET', `/quotes/${before.id}`, undefined, traveller.token)).json()) as Stay;
    expect(taxOf(again)).toBe(2 * 3 * 200);
  });

  it('refuses more children than guests (422), and fewer than none (422)', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, owner);

    expect((await quoteOf(app, traveller, listingId, { guests: 2, children: 3 })).status).toBe(422);
    expect((await quoteOf(app, traveller, listingId, { guests: 2, children: -1 })).status).toBe(422);
    expect((await quoteOf(app, traveller, listingId, { guests: 2, children: 2 })).status).toBe(201);
  });

  it('refuses children that are not a whole number (400)', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, owner);

    const response = await send(
      app,
      'POST',
      '/quotes',
      { listingId, checkIn: daysFromToday(1), checkOut: daysFromToday(2), guests: 2, children: '1' },
      traveller.token,
    );
    expect(response.status).toBe(400);
  });

  it('counts the children as guests for the extra guests fee, while only the taxable guests pay the tax', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const fee = await send(
      app,
      'PUT',
      `/listings/${listingId}/extra-guests`,
      { fromGuests: 1, perGuestPerNight: 500 },
      owner.token,
    );
    expect(fee.status).toBe(200);
    await setRule(app, { kind: 'per-guest-night', amount: 300, childrenUnder: 12 });

    const stay = await quoted(app, traveller, listingId, { guests: 3, children: 2, nights: 2 });

    // Three guests, one of them free: two extra guests for two nights; the tax is for the one taxable guest only.
    expect(stay.lines.find(line => line.label === 'Extra guests')).toEqual({
      label: 'Extra guests',
      for: 'host',
      amount: 2 * 2 * 500,
    });
    expect(taxOf(stay)).toBe(1 * 2 * 300);
  });

  it('counts the children as guests for the capacity: a stay with more guests than the listing takes is refused (422)', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, owner);

    expect((await quoteOf(app, traveller, listingId, { guests: 5, children: 1 })).status).toBe(422);
  });
});

describe('a booking under a city rule', () => {
  it('keeps the children and the tax of its quote, whatever the rule says later', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, owner);
    await setRule(app, { kind: 'per-guest-night', amount: 300, childrenUnder: 12 });
    const quote = await quoted(app, traveller, listingId, { guests: 2, children: 1, nights: 2 });

    const booked = await send(app, 'POST', '/bookings', { quoteId: quote.id }, traveller.token);
    expect(booked.status).toBe(201);
    const { id } = (await booked.json()) as { id: string };
    await setRule(app, { kind: 'per-guest-night', amount: 900, childrenUnder: null });

    const booking = (await (await send(app, 'GET', `/bookings/${id}`, undefined, traveller.token)).json()) as Stay;
    expect(booking.children).toBe(1);
    expect(taxOf(booking)).toBe(1 * 2 * 300);
    expect(booking.total).toBe(quote.total);
  });

  it('prices a change of dates as a quote would be today, with the booking children', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, owner);
    await setRule(app, { kind: 'per-guest-night', amount: 300, childrenUnder: 12 });
    const quote = await quoted(app, traveller, listingId, { guests: 2, children: 1, nights: 3 });
    const booked = await send(app, 'POST', '/bookings', { quoteId: quote.id }, traveller.token);
    const { id } = (await booked.json()) as { id: string };

    // The city changes its rule: the new stay is priced by it, with the one child of the booking exempt.
    await setRule(app, { kind: 'per-guest-night', amount: 500, childrenUnder: 12 });
    const changed = await send(
      app,
      'POST',
      `/bookings/${id}/change-dates`,
      { checkIn: daysFromToday(5), checkOut: daysFromToday(7) },
      traveller.token,
    );
    expect(changed.status).toBe(200);
    const booking = (await changed.json()) as Stay;

    expect(booking.children).toBe(1);
    expect(taxOf(booking)).toBe(1 * 2 * 500);
  });
});

describe('a quote under dated city rules (request 92)', () => {
  it('taxes each night by the rule of its own night: the example, 300 from the first night and 400 from the third gives 2 000', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, owner);
    await setRule(app, { kind: 'per-guest-night', amount: 300, childrenUnder: null, from: daysFromToday(1) });
    await setRule(app, { kind: 'per-guest-night', amount: 400, childrenUnder: null, from: daysFromToday(3) });

    const stay = await quoted(app, traveller, listingId, { guests: 2, checkIn: 1, nights: 3 });

    expect(taxOf(stay)).toBe(600 + 600 + 800);
    expect(stay.lines.filter(line => line.for === 'external')).toHaveLength(1);
    expect(stay.total).toBe(stay.lines.reduce((sum, line) => sum + line.amount, 0));
  });

  it('taxes a night before every rule of its city as the host declared it', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, owner, { touristTax: 200 });
    await setRule(app, { kind: 'per-guest-night', amount: 300, childrenUnder: null, from: daysFromToday(2) });

    // Night one is before the rule: 2 guests at the host's 200. Night two is under it: 2 guests at 300.
    const stay = await quoted(app, traveller, listingId, { guests: 2, checkIn: 1, nights: 2 });

    expect(taxOf(stay)).toBe(2 * 200 + 2 * 300);
  });

  it('exempts the children of a night under the age of that night’s own rule', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, owner);
    await setRule(app, { kind: 'per-guest-night', amount: 300, childrenUnder: 12, from: daysFromToday(1) });
    await setRule(app, { kind: 'per-guest-night', amount: 400, childrenUnder: null, from: daysFromToday(2) });

    // Night one: the child is exempt, 1 guest at 300. Night two: nobody is exempt, 2 guests at 400.
    const stay = await quoted(app, traveller, listingId, { guests: 2, children: 1, checkIn: 1, nights: 2 });

    expect(taxOf(stay)).toBe(1 * 300 + 2 * 400);
  });

  it('keeps the tax a quote showed when a rule starts on its nights, and prices a new quote under it', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const listingId = await published(app, owner, { touristTax: 200 });
    const before = await quoted(app, traveller, listingId, { guests: 2, checkIn: 1, nights: 2 });
    expect(taxOf(before)).toBe(2 * 200 * 2);

    await setRule(app, { kind: 'per-guest-night', amount: 300, childrenUnder: null, from: daysFromToday(1) });

    const read = await send(app, 'GET', `/quotes/${before.id}`, undefined, traveller.token);
    expect(taxOf((await read.json()) as Stay)).toBe(2 * 200 * 2);
    const after = await quoted(app, traveller, listingId, { guests: 2, checkIn: 1, nights: 2 });
    expect(taxOf(after)).toBe(2 * 300 * 2);
  });
});
