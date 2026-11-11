import { Application, createApplication } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const ADMIN = 'admin@example.com';
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};
const HOUSE_RULES = { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };
/** Lisbon's numbers: two capitals and three digits, as the town hall writes them. */
const LISBON_RULE = { required: true, pattern: '[A-Z]{2}\\d{3}' };

interface Account {
  id: string;
  token: string;
}

interface Entry {
  id: string;
  at: string;
  adminId: string;
  action: string;
  subjectId: string;
  note: string | null;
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

const admin = (app: Application) => account(app, ADMIN, ['host']);
const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);
const traveller = (app: Application, email = 'traveller@example.com') => account(app, email, ['traveller']);

/** Sets a city's rule as an administrator, by the city's name as written in the route. */
const setRule = (app: Application, token: string | undefined, city: string, rule: unknown) =>
  send(app, 'PUT', `/admin/cities/${encodeURIComponent(city)}/registration`, rule, token);

/** A draft listing as its host made it, in `city`. Each step is checked, so a set-up that is refused fails here. */
async function draft(app: Application, owner: Account, city = DESCRIPTION.city): Promise<string> {
  const created = await send(app, 'POST', '/listings', { ...DESCRIPTION, city }, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await send(app, 'PUT', `/listings/${id}/house-rules`, HOUSE_RULES, owner.token)).status).toBe(200);
  return id;
}

const publish = (app: Application, owner: Account, id: string) =>
  send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token);

const setNumber = (app: Application, owner: Account, id: string, number: unknown) =>
  send(app, 'PUT', `/listings/${id}/registration-number`, { number }, owner.token);

/** The listing as a viewer reads it (signed out when no token is given), checked to be read. */
async function read(
  app: Application,
  id: string,
  token?: string,
): Promise<{ status: string; registrationNumber: string | null }> {
  const response = await send(app, 'GET', `/listings/${id}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as { status: string; registrationNumber: string | null };
}

/** The audit log about one subject, as an administrator reads it. */
async function entriesAbout(app: Application, subjectId: string, token: string): Promise<Entry[]> {
  const response = await send(app, 'GET', `/admin/audit?subjectId=${encodeURIComponent(subjectId)}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Entry[];
}

describe("a city's registration rule", () => {
  it('reads no rule for a city no administrator has set, signed in or not', async () => {
    const app = await start();
    const someone = await traveller(app);

    for (const token of [undefined, someone.token]) {
      const response = await send(app, 'GET', '/cities/Lisbon/registration', undefined, token);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ required: false, pattern: null });
    }
  });

  it('is set by an administrator, and read back by anyone whatever the case of the city name', async () => {
    const app = await start();
    const administrator = await admin(app);

    const set = await setRule(app, administrator.token, 'LISBON', LISBON_RULE);
    expect(set.status).toBe(200);
    expect(await set.json()).toEqual(LISBON_RULE);

    for (const name of ['Lisbon', 'lisbon', 'LISBON']) {
      const response = await send(app, 'GET', `/cities/${name}/registration`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(LISBON_RULE);
    }
  });

  it('replaces the rule it had, and lifts it with required false and a null pattern', async () => {
    const app = await start();
    const administrator = await admin(app);
    await setRule(app, administrator.token, 'Lisbon', LISBON_RULE);

    const replaced = { required: true, pattern: '\\d{5}' };
    expect((await setRule(app, administrator.token, 'Lisbon', replaced)).status).toBe(200);
    expect(await (await send(app, 'GET', '/cities/Lisbon/registration')).json()).toEqual(replaced);

    expect((await setRule(app, administrator.token, 'Lisbon', { required: false, pattern: null })).status).toBe(200);
    expect(await (await send(app, 'GET', '/cities/Lisbon/registration')).json()).toEqual({
      required: false,
      pattern: null,
    });
  });

  it('keeps a pattern given with no number required, as given', async () => {
    const app = await start();
    const administrator = await admin(app);

    const set = await setRule(app, administrator.token, 'Porto', { required: false, pattern: '[A-Z]+' });
    expect(set.status).toBe(200);
    expect(await (await send(app, 'GET', '/cities/Porto/registration')).json()).toEqual({
      required: false,
      pattern: '[A-Z]+',
    });
  });

  it('refuses a rule with no pattern while a number is required, or a pattern that is not a regular expression, and writes nothing', async () => {
    const app = await start();
    const administrator = await admin(app);
    const refused = [
      { required: true, pattern: null },
      { required: true, pattern: '[A-Z' },
      { required: false, pattern: 'a\\' },
      // Closes the group early: on its own it is not a regular expression, so it cannot widen the whole-number match.
      { required: true, pattern: 'a)|(?:b' },
    ];

    for (const rule of refused) {
      const response = await setRule(app, administrator.token, 'Lisbon', rule);
      expect(response.status).toBe(422);
    }

    expect(await (await send(app, 'GET', '/cities/Lisbon/registration')).json()).toEqual({
      required: false,
      pattern: null,
    });
    expect(await entriesAbout(app, 'lisbon', administrator.token)).toEqual([]);
  });

  it('is set by an administrator alone: a host or a traveller is refused (403), and signed out is refused (401)', async () => {
    const app = await start();
    const owner = await host(app);
    const someone = await traveller(app);

    expect((await setRule(app, owner.token, 'Lisbon', LISBON_RULE)).status).toBe(403);
    expect((await setRule(app, someone.token, 'Lisbon', LISBON_RULE)).status).toBe(403);
    expect((await setRule(app, undefined, 'Lisbon', LISBON_RULE)).status).toBe(401);
    expect(await (await send(app, 'GET', '/cities/Lisbon/registration')).json()).toEqual({
      required: false,
      pattern: null,
    });
  });

  it('needs both fields of the body, for an administrator (400)', async () => {
    const app = await start();
    const administrator = await admin(app);

    expect((await setRule(app, administrator.token, 'Lisbon', { required: true })).status).toBe(400);
    expect((await setRule(app, administrator.token, 'Lisbon', { pattern: null })).status).toBe(400);
  });

  it('refuses a city named by spaces only (422)', async () => {
    const app = await start();
    const administrator = await admin(app);

    expect((await setRule(app, administrator.token, '  ', LISBON_RULE)).status).toBe(422);
  });

  it('writes an entry of the audit log for each rule set: the administrator, the city in lower case, and no note', async () => {
    const app = await start();
    const administrator = await admin(app);

    await setRule(app, administrator.token, 'LISBON', LISBON_RULE);
    await setRule(app, administrator.token, 'Lisbon', { required: false, pattern: null });

    const entries = await entriesAbout(app, 'lisbon', administrator.token);
    expect(entries).toHaveLength(2);
    for (const entry of entries) {
      expect(entry).toEqual({
        id: expect.any(String),
        at: expect.any(String),
        adminId: administrator.id,
        action: 'city-registration-set',
        subjectId: 'lisbon',
        note: null,
      });
    }
  });
});

describe('the registration number of a listing', () => {
  it('is null until its host gives one, which is kept as given, and anyone who sees the listing reads it', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await draft(app, owner);
    expect((await read(app, id, owner.token)).registrationNumber).toBeNull();

    const given = await setNumber(app, owner, id, '  AB123 ');
    expect(given.status).toBe(200);
    expect(await given.json()).toEqual({ registrationNumber: '  AB123 ' });

    expect((await read(app, id, owner.token)).registrationNumber).toBe('  AB123 ');
    expect((await publish(app, owner, id)).status).toBe(200);
    expect((await read(app, id)).registrationNumber).toBe('  AB123 ');
  });

  it('is replaced by the number given after it', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await draft(app, owner);
    await setNumber(app, owner, id, 'AB123');

    await setNumber(app, owner, id, 'CD456');
    expect((await read(app, id, owner.token)).registrationNumber).toBe('CD456');
  });

  it('is given by the host or a manager of its organisation, not by a viewer or a stranger', async () => {
    const app = await start();
    const owner = await host(app);
    const manager = await traveller(app, 'manager@example.com');
    const viewer = await traveller(app, 'viewer@example.com');
    const stranger = await traveller(app, 'stranger@example.com');
    const created = await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, owner.token);
    const { id: organisationId } = (await created.json()) as { id: string };
    await send(
      app,
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'manager@example.com', role: 'manager' },
      owner.token,
    );
    await send(
      app,
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'viewer@example.com', role: 'viewer' },
      owner.token,
    );
    const id = await draft(app, owner);
    expect(
      (await send(app, 'POST', `/listings/${id}/move-to-organisation`, { organisationId }, owner.token)).status,
    ).toBe(200);
    expect((await publish(app, owner, id)).status).toBe(200);

    expect((await setNumber(app, viewer, id, 'AB123')).status).toBe(403);
    expect((await setNumber(app, stranger, id, 'AB123')).status).toBe(403);
    expect((await setNumber(app, manager, id, 'AB123')).status).toBe(200);
    expect((await read(app, id)).registrationNumber).toBe('AB123');
  });

  it('is hidden from anyone who cannot see a draft listing, and is not given once the listing is archived (409)', async () => {
    const app = await start();
    const owner = await host(app);
    const someone = await traveller(app);
    const id = await draft(app, owner);

    expect((await send(app, 'GET', `/listings/${id}`, undefined, someone.token)).status).toBe(404);
    expect((await setNumber(app, owner, id, 'AB123')).status).toBe(200);

    expect((await send(app, 'POST', `/listings/${id}/archive`, undefined, owner.token)).status).toBe(200);
    expect((await setNumber(app, owner, id, 'CD456')).status).toBe(409);
    expect((await read(app, id, owner.token)).registrationNumber).toBe('AB123');
  });

  it('is refused (422) when empty, only spaces, or longer than 50 characters, counting characters and not UTF-16 units', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await draft(app, owner);

    for (const number of ['', '   ', 'A'.repeat(51), '🏠'.repeat(51)]) {
      expect((await setNumber(app, owner, id, number)).status).toBe(422);
    }
    expect((await read(app, id, owner.token)).registrationNumber).toBeNull();

    expect((await setNumber(app, owner, id, 'A'.repeat(50))).status).toBe(200);
    expect((await setNumber(app, owner, id, '🏠'.repeat(50))).status).toBe(200);
  });

  it('needs a number that is text (400)', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await draft(app, owner);

    expect((await setNumber(app, owner, id, 12345)).status).toBe(400);
  });
});

describe("publishing against the city's rule", () => {
  it('publishes a listing in a city with no rule, with no number', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await draft(app, owner);

    const published = await publish(app, owner, id);
    expect(published.status).toBe(200);
    expect(await published.json()).toHaveProperty('status', 'published');
  });

  it('refuses a draft in a city that requires a number without one, or with one its pattern does not accept, and changes nothing', async () => {
    const app = await start();
    const administrator = await admin(app);
    const owner = await host(app);
    await setRule(app, administrator.token, 'LISBON', LISBON_RULE);
    // The listing's city is given in another case: the rule is the same city's.
    const id = await draft(app, owner, 'lisbon');

    const refusal = await publish(app, owner, id);
    expect(refusal.status).toBe(422);
    expect(await refusal.json()).toEqual({ error: 'REGISTRATION_NUMBER' });
    expect((await read(app, id, owner.token)).status).toBe('draft');

    await setNumber(app, owner, id, 'ab123');
    expect((await publish(app, owner, id)).status).toBe(422);
    await setNumber(app, owner, id, 'AB1234');
    expect((await publish(app, owner, id)).status).toBe(422);
    expect((await read(app, id, owner.token)).status).toBe('draft');

    await setNumber(app, owner, id, 'AB123');
    expect((await publish(app, owner, id)).status).toBe(200);
    expect((await read(app, id)).status).toBe('published');
  });

  it('matches the whole number as written, with the case of its letters, so a part of it does not do', async () => {
    const app = await start();
    const administrator = await admin(app);
    const owner = await host(app);
    await setRule(app, administrator.token, 'Lisbon', { required: true, pattern: 'A|B' });
    const id = await draft(app, owner);

    for (const number of ['AB', 'xA', 'a']) {
      await setNumber(app, owner, id, number);
      expect((await publish(app, owner, id)).status).toBe(422);
    }
    await setNumber(app, owner, id, 'B');
    expect((await publish(app, owner, id)).status).toBe(200);
  });

  it('checks the city a listing has when it is published, not the one it had before', async () => {
    const app = await start();
    const administrator = await admin(app);
    const owner = await host(app);
    await setRule(app, administrator.token, 'Lisbon', LISBON_RULE);
    const id = await draft(app, owner, 'Porto');
    expect((await publish(app, owner, id)).status).toBe(200);
    await send(app, 'POST', `/listings/${id}/suspend`, undefined, owner.token);

    const moved = await send(app, 'PUT', `/listings/${id}`, { ...DESCRIPTION, city: 'Lisbon' }, owner.token);
    expect(moved.status).toBe(200);
    expect((await publish(app, owner, id)).status).toBe(422);
  });

  it('checks a listing the host suspended before publishing it again', async () => {
    const app = await start();
    const administrator = await admin(app);
    const owner = await host(app);
    const id = await draft(app, owner);
    expect((await publish(app, owner, id)).status).toBe(200);
    expect((await send(app, 'POST', `/listings/${id}/suspend`, undefined, owner.token)).status).toBe(200);
    await setRule(app, administrator.token, 'Lisbon', LISBON_RULE);

    expect((await publish(app, owner, id)).status).toBe(422);
    expect((await read(app, id, owner.token)).status).toBe('suspended');

    await setNumber(app, owner, id, 'AB123');
    expect((await publish(app, owner, id)).status).toBe(200);
  });

  it('leaves a listing published before its city got a rule published, whatever its number or city becomes', async () => {
    const app = await start();
    const administrator = await admin(app);
    const owner = await host(app);
    const id = await draft(app, owner);
    expect((await publish(app, owner, id)).status).toBe(200);

    await setRule(app, administrator.token, 'Lisbon', LISBON_RULE);
    expect((await read(app, id, owner.token)).status).toBe('published');
    expect((await read(app, id, owner.token)).registrationNumber).toBeNull();

    await setNumber(app, owner, id, 'zz');
    expect((await read(app, id)).status).toBe('published');
    await send(app, 'PUT', `/listings/${id}`, { ...DESCRIPTION, city: 'Porto' }, owner.token);
    expect((await read(app, id)).status).toBe('published');
  });

  it('publishes a listing in a city whose rule is lifted, with no number', async () => {
    const app = await start();
    const administrator = await admin(app);
    const owner = await host(app);
    await setRule(app, administrator.token, 'Lisbon', LISBON_RULE);
    const id = await draft(app, owner);
    expect((await publish(app, owner, id)).status).toBe(422);

    await setRule(app, administrator.token, 'Lisbon', { required: false, pattern: null });
    expect((await publish(app, owner, id)).status).toBe(200);
  });

  it('keeps the rule and the number a restart reads them from the database', async () => {
    const app = await start();
    const administrator = await admin(app);
    const owner = await host(app);
    await setRule(app, administrator.token, 'Lisbon', LISBON_RULE);
    const id = await draft(app, owner);
    await setNumber(app, owner, id, 'AB123');
    await app.stop();
    started.splice(started.indexOf(app), 1);

    const restarted = await start();
    expect(await (await send(restarted, 'GET', '/cities/lisbon/registration')).json()).toEqual(LISBON_RULE);
    expect((await read(restarted, id, owner.token)).registrationNumber).toBe('AB123');
    expect((await publish(restarted, owner, id)).status).toBe(200);
  });
});
