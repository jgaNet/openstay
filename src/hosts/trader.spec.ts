import { Application, createApplication } from '../app';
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
const HOUSE_RULES = { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };
const TRADER = {
  legalName: 'Harbour Lets Ltd',
  registrationNumber: 'PT-509123456',
  address: 'Rua do Porto 1, 1100-001 Lisboa',
};

interface Account {
  id: string;
  token: string;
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
  const app = await createApplication({ databaseUrl, paymentProviderUrl: undefined });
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

const host = (app: Application) => account(app, 'host@example.com', ['host']);
const traveller = (app: Application) => account(app, 'traveller@example.com', ['traveller']);

const giveTrader = (app: Application, by: Account, trader: unknown = TRADER) =>
  send(app, 'PUT', '/hosts/me/trader', trader, by.token);

/** A published listing as its host made it. Each step is checked, so a set-up that is refused fails here. */
async function published(app: Application, owner: Account, title = DESCRIPTION.title): Promise<string> {
  const created = await send(app, 'POST', '/listings', { ...DESCRIPTION, title }, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await send(app, 'PUT', `/listings/${id}/house-rules`, HOUSE_RULES, owner.token)).status).toBe(200);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** The trader a listing shows to a viewer (signed out when no token is given), checked to be read. */
async function traderOf(app: Application, listingId: string, token?: string): Promise<unknown> {
  const response = await send(app, 'GET', `/listings/${listingId}`, undefined, token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { trader: unknown }).trader;
}

describe('giving trader information', () => {
  it('makes a host professional, and reads it back as it was given', async () => {
    const app = await start();
    const owner = await host(app);

    const given = await giveTrader(app, owner);
    expect(given.status).toBe(200);
    expect(await given.json()).toEqual(TRADER);

    const read = await send(app, 'GET', '/hosts/me/trader', undefined, owner.token);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual(TRADER);
  });

  it('replaces what it gave before', async () => {
    const app = await start();
    const owner = await host(app);
    await giveTrader(app, owner);

    const replacement = { legalName: 'Tejo Stays', registrationNumber: 'NIF-2', address: 'Av. da Liberdade 9' };
    expect((await giveTrader(app, owner, replacement)).status).toBe(200);

    const read = await send(app, 'GET', '/hosts/me/trader', undefined, owner.token);
    expect(await read.json()).toEqual(replacement);
  });

  it('keeps each value as given, without trimming it', async () => {
    const app = await start();
    const owner = await host(app);
    const spaced = { legalName: '  Harbour Co  ', registrationNumber: ' 42 ', address: ' Rua 1 ' };

    expect((await giveTrader(app, owner, spaced)).status).toBe(200);
    const read = await send(app, 'GET', '/hosts/me/trader', undefined, owner.token);
    expect(await read.json()).toEqual(spaced);
  });

  it('accepts each field at its shortest and its longest', async () => {
    const app = await start();
    const owner = await host(app);

    const shortest = { legalName: 'H', registrationNumber: 'R', address: 'A' };
    expect((await giveTrader(app, owner, shortest)).status).toBe(200);

    const longest = {
      legalName: 'L'.repeat(200),
      registrationNumber: 'R'.repeat(50),
      address: 'A'.repeat(500),
    };
    expect((await giveTrader(app, owner, longest)).status).toBe(200);
    expect(await (await send(app, 'GET', '/hosts/me/trader', undefined, owner.token)).json()).toEqual(longest);
  });

  it('counts characters by code point, not by UTF-16 unit', async () => {
    const app = await start();
    const owner = await host(app);

    // Each of these is one character, two UTF-16 units: 200 of them fit the legal name, 201 do not.
    expect((await giveTrader(app, owner, { ...TRADER, legalName: '𝓗'.repeat(200) })).status).toBe(200);
    expect((await giveTrader(app, owner, { ...TRADER, legalName: '𝓗'.repeat(201) })).status).toBe(400);
  });

  it('refuses a field that is empty, only spaces, or too long, and changes nothing', async () => {
    const app = await start();
    const owner = await host(app);
    await giveTrader(app, owner);

    const refused = [
      { ...TRADER, legalName: '' },
      { ...TRADER, legalName: '   ' },
      { ...TRADER, legalName: 'L'.repeat(201) },
      { ...TRADER, registrationNumber: '' },
      { ...TRADER, registrationNumber: ' \t ' },
      { ...TRADER, registrationNumber: 'R'.repeat(51) },
      { ...TRADER, address: '' },
      { ...TRADER, address: '  ' },
      { ...TRADER, address: 'A'.repeat(501) },
    ];
    for (const trader of refused) {
      expect((await giveTrader(app, owner, trader)).status).toBe(400);
    }

    const read = await send(app, 'GET', '/hosts/me/trader', undefined, owner.token);
    expect(await read.json()).toEqual(TRADER);
  });

  it('refuses a body that lacks a field, or gives a field that is not text', async () => {
    const app = await start();
    const owner = await host(app);

    const missing = { legalName: 'Harbour Lets Ltd', registrationNumber: 'PT-1' };
    expect((await giveTrader(app, owner, missing)).status).toBe(400);
    expect((await giveTrader(app, owner, { ...TRADER, registrationNumber: 509123456 })).status).toBe(400);
    expect((await send(app, 'GET', '/hosts/me/trader', undefined, owner.token)).status).toBe(404);
  });
});

describe('what the application keeps', () => {
  it('keeps the trader information of a host after a restart on the same database', async () => {
    const first = await start();
    const owner = await host(first);
    const listingId = await published(first, owner);
    await giveTrader(first, owner);
    await first.stop();
    started.splice(started.indexOf(first), 1);

    const second = await start();
    expect(await (await send(second, 'GET', '/hosts/me/trader', undefined, owner.token)).json()).toEqual(TRADER);
    expect(await traderOf(second, listingId)).toEqual(TRADER);
  });
});

describe('clearing trader information', () => {
  it('makes the host private again: it reads 404, and its listings show trader null', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    await giveTrader(app, owner);

    const cleared = await send(app, 'POST', '/hosts/me/trader/clear', undefined, owner.token);
    expect(cleared.status).toBe(204);

    const read = await send(app, 'GET', '/hosts/me/trader', undefined, owner.token);
    expect(read.status).toBe(404);
    expect(await traderOf(app, listingId)).toBeNull();
  });

  it('clears a host that is private already, and changes nothing', async () => {
    const app = await start();
    const owner = await host(app);

    expect((await send(app, 'POST', '/hosts/me/trader/clear', undefined, owner.token)).status).toBe(204);
    expect((await send(app, 'GET', '/hosts/me/trader', undefined, owner.token)).status).toBe(404);
  });

  it('makes a host professional again when it gives trader information after clearing', async () => {
    const app = await start();
    const owner = await host(app);
    await giveTrader(app, owner);
    await send(app, 'POST', '/hosts/me/trader/clear', undefined, owner.token);

    expect((await giveTrader(app, owner)).status).toBe(200);
    expect(await (await send(app, 'GET', '/hosts/me/trader', undefined, owner.token)).json()).toEqual(TRADER);
  });
});

describe('who gives and reads trader information', () => {
  it('is refused to a traveller, and to someone not signed in', async () => {
    const app = await start();
    const guest = await traveller(app);

    for (const response of [
      await giveTrader(app, guest),
      await send(app, 'GET', '/hosts/me/trader', undefined, guest.token),
      await send(app, 'POST', '/hosts/me/trader/clear', undefined, guest.token),
    ]) {
      expect(response.status).toBe(403);
    }
    expect((await send(app, 'PUT', '/hosts/me/trader', TRADER)).status).toBe(401);
    expect((await send(app, 'GET', '/hosts/me/trader')).status).toBe(401);
    expect((await send(app, 'POST', '/hosts/me/trader/clear')).status).toBe(401);
  });

  it('keeps one host’s trader information from another host', async () => {
    const app = await start();
    const first = await host(app);
    const second = await account(app, 'other@example.com', ['host']);
    await giveTrader(app, first);

    expect((await send(app, 'GET', '/hosts/me/trader', undefined, second.token)).status).toBe(404);
    await send(app, 'POST', '/hosts/me/trader/clear', undefined, second.token);
    expect(await (await send(app, 'GET', '/hosts/me/trader', undefined, first.token)).json()).toEqual(TRADER);
  });
});

describe('the trader on a listing', () => {
  it('shows the host’s trader information to anyone who can see the listing', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    await giveTrader(app, owner);

    expect(await traderOf(app, listingId)).toEqual(TRADER);
    expect(await traderOf(app, listingId, (await traveller(app)).token)).toEqual(TRADER);
  });

  it('shows null for a host that never gave trader information', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);

    expect(await traderOf(app, listingId)).toBeNull();
  });

  it('shows a change on every listing of the host at once', async () => {
    const app = await start();
    const owner = await host(app);
    const first = await published(app, owner, 'Loft one');
    const second = await published(app, owner, 'Loft two');

    await giveTrader(app, owner);
    expect(await traderOf(app, first)).toEqual(TRADER);
    expect(await traderOf(app, second)).toEqual(TRADER);

    const replacement = { legalName: 'Tejo Stays', registrationNumber: 'NIF-2', address: 'Av. da Liberdade 9' };
    await giveTrader(app, owner, replacement);
    expect(await traderOf(app, first)).toEqual(replacement);
    expect(await traderOf(app, second)).toEqual(replacement);
  });

  it('shows the host’s trader information on a listing of its organisation', async () => {
    const app = await start();
    const owner = await host(app);
    const created = await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, owner.token);
    const { id: organisationId } = (await created.json()) as { id: string };
    const listingId = await published(app, owner);
    expect(
      (await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId }, owner.token)).status,
    ).toBe(200);

    expect(await traderOf(app, listingId)).toBeNull();
    await giveTrader(app, owner);
    expect(await traderOf(app, listingId)).toEqual(TRADER);
  });

  it('shows what the host gives on its listings only, not another host’s', async () => {
    const app = await start();
    const owner = await host(app);
    const other = await account(app, 'other@example.com', ['host']);
    const ownListing = await published(app, owner);
    const otherListing = await published(app, other, 'Other loft');
    await giveTrader(app, owner);

    expect(await traderOf(app, ownListing)).toEqual(TRADER);
    expect(await traderOf(app, otherListing)).toBeNull();
  });
});
