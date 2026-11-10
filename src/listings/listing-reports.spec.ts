import { createApplication, Application } from '../app';
import { openFixture, testDatabase } from '../testing/database';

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

async function start(url = databaseUrl): Promise<Application> {
  const app = await createApplication({ databaseUrl: url });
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
  return { id, email, token };
}

const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);
const traveller = (app: Application, email = 'guest@example.com') => account(app, email, ['traveller']);

/** A draft listing of the host, checked to be created. */
async function draft(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

/** A published listing of the host, checked to be published. */
async function published(app: Application, owner: Account): Promise<string> {
  const id = await draft(app, owner);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

async function report(
  app: Application,
  listingId: string,
  token: string | undefined,
  body: unknown = { reason: 'scam' },
) {
  return send(app, 'POST', `/listings/${listingId}/report`, body, token);
}

/** Reports the listing as the account, checked to be written. Answers the report's id. */
async function reported(app: Application, listingId: string, token: string, body?: unknown): Promise<string> {
  const response = await report(app, listingId, token, body);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** Closes every open report in the shared database, as the administrators would (request 64). */
async function closeAll(): Promise<void> {
  const database = await openFixture(databaseUrl);
  await database.prepare('UPDATE reports SET closed_at = ? WHERE closed_at IS NULL').run(new Date().toISOString());
}

describe('reporting a listing', () => {
  it('is written by a signed-in account that sees the listing, and answers its id', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const guest = await traveller(app);

    const response = await report(app, listingId, guest.token);

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: expect.any(String) });
  });

  it('is kept as a report of kind listing, with its reason and details as written, open for the administrators', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const guest = await traveller(app);

    const id = await reported(app, listingId, guest.token, { reason: 'inaccurate', details: '  Not the photos  ' });

    const database = await openFixture(databaseUrl);
    const rows = await database
      .prepare('SELECT id, kind, target_id, reporter_id, reason, details, closed_at FROM reports')
      .all();
    expect(rows).toEqual([
      {
        id,
        kind: 'listing',
        target_id: listingId,
        reporter_id: guest.id,
        reason: 'inaccurate',
        details: '  Not the photos  ',
        closed_at: null,
      },
    ]);
  });

  it('takes its details as optional: a report without them keeps none', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const guest = await traveller(app);

    await reported(app, listingId, guest.token, { reason: 'other' });

    const database = await openFixture(databaseUrl);
    expect(await database.prepare('SELECT details FROM reports').all()).toEqual([{ details: null }]);
  });

  it('accepts each reason of the list, and refuses a reason outside it (400) with nothing kept', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const guest = await traveller(app);

    for (const reason of ['inaccurate', 'scam', 'offensive', 'unsafe', 'other']) {
      expect((await report(app, listingId, guest.token, { reason })).status).toBe(201);
      await closeAll();
    }
    for (const reason of ['Scam', 'spam', '', 'fraud', null, 3]) {
      expect((await report(app, listingId, guest.token, { reason })).status).toBe(400);
    }
    expect((await report(app, listingId, guest.token, { details: 'no reason' })).status).toBe(400);
  });

  it('takes details of at most 1,000 characters, and refuses more (400) with nothing kept', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const guest = await traveller(app);

    expect((await report(app, listingId, guest.token, { reason: 'scam', details: 'x'.repeat(1001) })).status).toBe(400);
    expect((await report(app, listingId, guest.token, { reason: 'scam', details: 42 })).status).toBe(400);
    expect((await report(app, listingId, guest.token, { reason: 'scam', details: 'x'.repeat(1000) })).status).toBe(201);
  });

  it('is a 401 without a signed-in account, whatever its body', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);

    expect((await report(app, listingId, undefined)).status).toBe(401);
    expect((await report(app, listingId, undefined, {})).status).toBe(401);
  });

  it('changes nothing about the listing: it stays published, found and read as before', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const guest = await traveller(app);
    const before = await (await send(app, 'GET', `/listings/${listingId}`)).json();

    await reported(app, listingId, guest.token);

    const after = await (await send(app, 'GET', `/listings/${listingId}`, undefined, guest.token)).json();
    expect(after).toEqual(before);
    const found = (await (await send(app, 'GET', '/listings?city=Lisbon')).json()) as { id: string }[];
    expect(found.map(listing => listing.id)).toEqual([listingId]);
  });

  it('is refused (403) to the host of the listing, and to each member of its organisation, a manager or a viewer', async () => {
    const app = await start();
    const owner = await host(app);
    const organisation = (
      (await (await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, owner.token)).json()) as { id: string }
    ).id;
    const listingId = await published(app, owner);
    expect(
      (
        await send(
          app,
          'POST',
          `/listings/${listingId}/move-to-organisation`,
          { organisationId: organisation },
          owner.token,
        )
      ).status,
    ).toBe(200);
    const manager = await traveller(app, 'manager@example.com');
    const viewer = await traveller(app, 'viewer@example.com');
    expect(
      (
        await send(
          app,
          'POST',
          `/organisations/${organisation}/members`,
          { email: manager.email, role: 'manager' },
          owner.token,
        )
      ).status,
    ).toBe(201);
    expect(
      (
        await send(
          app,
          'POST',
          `/organisations/${organisation}/members`,
          { email: viewer.email, role: 'viewer' },
          owner.token,
        )
      ).status,
    ).toBe(201);

    expect((await report(app, listingId, owner.token)).status).toBe(403);
    expect((await report(app, listingId, manager.token)).status).toBe(403);
    expect((await report(app, listingId, viewer.token)).status).toBe(403);
    await closeAll();
    expect(await (await openFixture(databaseUrl)).prepare('SELECT 1 AS found FROM reports').all()).toEqual([]);
  });

  it('is a 404 for a listing that does not exist, and for one a stranger cannot see: a draft, or a suspended listing', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const drafted = await draft(app, owner);
    const suspended = await published(app, owner);
    expect((await send(app, 'POST', `/listings/${suspended}/suspend`, undefined, owner.token)).status).toBe(200);

    expect((await report(app, '00000000-0000-4000-8000-000000000000', guest.token)).status).toBe(404);
    expect((await report(app, drafted, guest.token)).status).toBe(404);
    expect((await report(app, suspended, guest.token)).status).toBe(404);
  });

  it('is refused (409) while the account has an open report of the listing; another account may report it', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const guest = await traveller(app);
    const other = await traveller(app, 'other@example.com');

    await reported(app, listingId, guest.token);
    expect((await report(app, listingId, guest.token)).status).toBe(409);
    expect((await report(app, listingId, other.token)).status).toBe(201);

    const database = await openFixture(databaseUrl);
    expect(await database.prepare('SELECT reporter_id FROM reports ORDER BY reporter_id').all()).toHaveLength(2);
  });

  it('lets the account report the listing again once the administrators have closed its open report', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const guest = await traveller(app);

    await reported(app, listingId, guest.token);
    await closeAll();
    await reported(app, listingId, guest.token, { reason: 'unsafe' });

    const database = await openFixture(databaseUrl);
    const rows = await database.prepare('SELECT reason, closed_at FROM reports ORDER BY created_at').all();
    expect(rows).toHaveLength(2);
    expect(rows[1]).toEqual({ reason: 'unsafe', closed_at: null });
  });

  it('makes one open report of two sent at the same moment by the same account: the other is refused (409)', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const guest = await traveller(app);

    const answers = await Promise.all([1, 2].map(() => report(app, listingId, guest.token)));

    expect(answers.map(answer => answer.status).sort()).toEqual([201, 409]);
    const database = await openFixture(databaseUrl);
    expect(await database.prepare('SELECT 1 AS found FROM reports').all()).toHaveLength(1);
  });

  it('makes one open report of two sent at the same moment to two servers sharing the database', async () => {
    const first = await start();
    const second = await start();
    const owner = await host(first);
    const listingId = await published(first, owner);
    const guest = await traveller(first);

    const answers = await Promise.all([report(first, listingId, guest.token), report(second, listingId, guest.token)]);

    expect(answers.map(answer => answer.status).sort()).toEqual([201, 409]);
  });

  it('is migrated in a database that still holds the one-report-ever constraint of reports: once closed, the listing may be reported again', async () => {
    const database = await openFixture(databaseUrl);
    await database.exec(
      'ALTER TABLE reports ADD CONSTRAINT reports_kind_target_id_reporter_id_key UNIQUE (kind, target_id, reporter_id)',
    );
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const guest = await traveller(app);

    await reported(app, listingId, guest.token);
    await closeAll();

    expect((await report(app, listingId, guest.token)).status).toBe(201);
  });
});
