import { Application, createApplication } from '../app';
import { openFixture, testDatabase } from '../testing/database';
import { changedRecently, checkHolder, normalizeIban, RECENT_CHANGE_MS } from './bank-details';

const PASSWORD = 'correct horse';
const DAY_MS = 86_400_000;
/** Valid IBANs, as published in the standard's own examples. */
const GERMAN_IBAN = 'DE89 3704 0044 0532 0130 00';
const BRITISH_IBAN = 'GB82WEST12345698765432';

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

interface Account {
  id: string;
  token: string;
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

const setDetails = (app: Application, by: Account, iban: string, holder = 'Ada Host') =>
  send(app, 'PUT', '/hosts/me/bank-details', { iban, holder }, by.token);

/** Moves the time the host's IBAN took its value back by `ms`, as if it had been set that long ago. */
async function changedAgo(hostId: string, ms: number): Promise<void> {
  const database = await openFixture(databaseUrl);
  await database
    .prepare('UPDATE host_bank_details SET changed_at = ? WHERE host_id = ?')
    .run(new Date(Date.now() - ms).toISOString(), hostId);
}

describe('normalising an IBAN', () => {
  it('ignores spaces and keeps letters upper-case, without spaces', () => {
    expect(normalizeIban('de89 3704 0044 0532 0130 00')).toBe('DE89370400440532013000');
    expect(normalizeIban(BRITISH_IBAN.toLowerCase())).toBe(BRITISH_IBAN);
  });

  it('refuses an IBAN whose check digits are wrong, or whose shape is wrong', () => {
    expect(() => normalizeIban('GB82WEST12345698765433')).toThrow('check digits');
    expect(() => normalizeIban('GB82WEST1234')).toThrow('two letters');
    expect(() => normalizeIban('1182WEST12345698765432')).toThrow('two letters');
    expect(() => normalizeIban('GB82WEST12345698765432123456789012345')).toThrow('two letters');
    expect(() => normalizeIban('')).toThrow('two letters');
  });
});

describe('checking a holder', () => {
  it('takes 1 to 100 characters, and not only spaces', () => {
    expect(checkHolder('A')).toBe('A');
    expect(checkHolder('a'.repeat(100))).toHaveLength(100);
    expect(() => checkHolder('')).toThrow('holder');
    expect(() => checkHolder('   ')).toThrow('holder');
    expect(() => checkHolder('a'.repeat(101))).toThrow('holder');
  });
});

describe('a recent change of IBAN', () => {
  const now = Date.parse('2030-01-08T12:00:00.000Z');
  const ago = (ms: number) => new Date(now - ms).toISOString();

  it('is flagged for less than 168 hours, and not from 168 hours on', () => {
    expect(changedRecently(ago(0), now)).toBe(true);
    expect(changedRecently(ago(RECENT_CHANGE_MS - 1), now)).toBe(true);
    expect(changedRecently(ago(RECENT_CHANGE_MS), now)).toBe(false);
    expect(changedRecently(ago(8 * DAY_MS), now)).toBe(false);
  });
});

describe('a host sets its bank details', () => {
  it('sets them, answers them with the changedAt of the IBAN, and reads them back as kept', async () => {
    const app = await start();
    const owner = await host(app);
    expect((await send(app, 'GET', '/hosts/me/bank-details', undefined, owner.token)).status).toBe(404);

    const set = await setDetails(app, owner, 'de89 3704 0044 0532 0130 00', 'Ada Host');
    expect(set.status).toBe(200);
    const body = (await set.json()) as { iban: string; holder: string; changedAt: string };
    expect(body).toEqual({ iban: GERMAN_IBAN.replace(/ /g, ''), holder: 'Ada Host', changedAt: expect.any(String) });
    expect(Date.parse(body.changedAt)).toBeLessThanOrEqual(Date.now());

    const read = await send(app, 'GET', '/hosts/me/bank-details', undefined, owner.token);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual(body);
  });

  it('replaces them when set again: a new IBAN restarts the time it took its value, a new holder alone does not', async () => {
    const app = await start();
    const owner = await host(app);
    const first = (await (await setDetails(app, owner, GERMAN_IBAN)).json()) as { changedAt: string };
    await changedAgo(owner.id, 3 * DAY_MS);

    const sameIban = await setDetails(app, owner, GERMAN_IBAN, 'Grace Host');
    expect(await sameIban.json()).toEqual({
      iban: GERMAN_IBAN.replace(/ /g, ''),
      holder: 'Grace Host',
      changedAt: expect.any(String),
    });
    const afterHolder = (await (await send(app, 'GET', '/hosts/me/bank-details', undefined, owner.token)).json()) as {
      changedAt: string;
    };
    // The IBAN kept its value: the time it took it is still the one from three days ago, not the time of this call.
    expect(Math.abs(Date.parse(afterHolder.changedAt) - (Date.now() - 3 * DAY_MS))).toBeLessThan(60_000);
    expect(Date.parse(afterHolder.changedAt)).toBeLessThan(Date.parse(first.changedAt));

    const newIban = await setDetails(app, owner, BRITISH_IBAN, 'Grace Host');
    const body = (await newIban.json()) as { iban: string; changedAt: string };
    expect(body.iban).toBe(BRITISH_IBAN);
    expect(Date.parse(body.changedAt)).toBeGreaterThan(Date.now() - 60_000);
  });

  it('is refused (400) for an IBAN that is not valid, and the details already set stay', async () => {
    const app = await start();
    const owner = await host(app);
    await setDetails(app, owner, GERMAN_IBAN, 'Ada Host');

    const refused = await setDetails(app, owner, 'GB82WEST12345698765433', 'Someone Else');
    expect(refused.status).toBe(400);
    const read = (await (await send(app, 'GET', '/hosts/me/bank-details', undefined, owner.token)).json()) as {
      iban: string;
      holder: string;
    };
    expect(read).toMatchObject({ iban: GERMAN_IBAN.replace(/ /g, ''), holder: 'Ada Host' });
  });

  it('is refused (400) for a holder of no characters, only spaces, or more than 100', async () => {
    const app = await start();
    const owner = await host(app);
    expect((await setDetails(app, owner, GERMAN_IBAN, '')).status).toBe(400);
    expect((await setDetails(app, owner, GERMAN_IBAN, '  ')).status).toBe(400);
    expect((await setDetails(app, owner, GERMAN_IBAN, 'a'.repeat(101))).status).toBe(400);
    expect((await send(app, 'GET', '/hosts/me/bank-details', undefined, owner.token)).status).toBe(404);
  });

  it('is refused (403) for an account that is not a host, and (401) without a sign-in', async () => {
    const app = await start();
    const guest = await traveller(app);
    expect((await setDetails(app, guest, GERMAN_IBAN)).status).toBe(403);
    expect((await send(app, 'GET', '/hosts/me/bank-details', undefined, guest.token)).status).toBe(403);
    expect((await send(app, 'PUT', '/hosts/me/bank-details', { iban: GERMAN_IBAN, holder: 'x' })).status).toBe(401);
  });

  it('is refused (400) when the body is missing a field or gives a number where text is due', async () => {
    const app = await start();
    const owner = await host(app);
    expect((await send(app, 'PUT', '/hosts/me/bank-details', { iban: GERMAN_IBAN }, owner.token)).status).toBe(400);
    expect((await send(app, 'PUT', '/hosts/me/bank-details', { iban: 123, holder: 'x' }, owner.token)).status).toBe(
      400,
    );
  });

  it('keeps each host’s details apart', async () => {
    const app = await start();
    const first = await host(app);
    const second = await account(app, 'second@example.com', ['host']);
    await setDetails(app, first, GERMAN_IBAN, 'First');
    expect((await send(app, 'GET', '/hosts/me/bank-details', undefined, second.token)).status).toBe(404);
  });
});
