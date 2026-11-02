import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication, Application } from '../app';

const PASSWORD = 'correct horse';
const DAY_MS = 24 * 60 * 60 * 1000;
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};
const HOUSE_RULES = { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };

interface Account {
  id: string;
  email: string;
  token: string;
}

interface Member {
  accountId: string;
  email: string;
  role: string;
}

interface Organisation {
  id: string;
  ownerId: string;
  listingIds: string[];
  members: Member[];
}

interface Booking {
  id: string;
  status: string;
  cancellation?: { by: string };
  contact?: { email: string };
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-members-'));
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  rmSync(directory, { recursive: true, force: true });
});

async function start(): Promise<Application> {
  const app = await createApplication({ databasePath: join(directory, 'openstay.db') });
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

/** A draft listing of the host, with its house rules declared. */
async function draft(app: Application, owner: Account, title = DESCRIPTION.title): Promise<string> {
  const created = await send(app, 'POST', '/listings', { ...DESCRIPTION, title }, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await send(app, 'PUT', `/listings/${id}/house-rules`, HOUSE_RULES, owner.token)).status).toBe(200);
  return id;
}

/** A published listing of the host. */
async function published(app: Application, owner: Account, title?: string): Promise<string> {
  const id = await draft(app, owner, title);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** An organisation the host creates, checked to be created. */
async function organisation(app: Application, owner: Account, name = 'Harbour Co'): Promise<string> {
  const response = await send(app, 'POST', '/organisations', { name }, owner.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** The owner brings an account in with a role, checked to be added. */
async function bring(app: Application, owner: Account, orgId: string, member: Account, role: string): Promise<void> {
  const response = await send(
    app,
    'POST',
    `/organisations/${orgId}/members`,
    { email: member.email, role },
    owner.token,
  );
  expect(response.status).toBe(201);
}

/** Moves a listing its host owns into an organisation, checked to be moved. */
async function moveIn(app: Application, owner: Account, listingId: string, orgId: string): Promise<void> {
  const response = await send(
    app,
    'POST',
    `/listings/${listingId}/move-to-organisation`,
    { organisationId: orgId },
    owner.token,
  );
  expect(response.status).toBe(200);
}

/** An organisation with a published listing in it, its owner, and the id of each. */
async function staffed(app: Application) {
  const owner = await host(app);
  const orgId = await organisation(app, owner);
  const listingId = await published(app, owner);
  await moveIn(app, owner, listingId, orgId);
  return { owner, orgId, listingId };
}

async function readOrganisation(app: Application, orgId: string, viewer: Account): Promise<Organisation> {
  const response = await send(app, 'GET', `/organisations/${orgId}`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Organisation;
}

async function quoteAndBook(
  app: Application,
  booker: Account,
  listingId: string,
  from = 10,
  to = 13,
): Promise<{ status: number; id?: string }> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    booker.token,
  );
  expect(quote.status).toBe(201);
  const { id: quoteId } = (await quote.json()) as { id: string };
  const response = await send(app, 'POST', '/bookings', { quoteId }, booker.token);
  const body = response.status < 300 ? ((await response.json()) as { id: string }) : undefined;
  return { status: response.status, id: body?.id };
}

describe('bringing a member in', () => {
  it('adds an account by its email as a manager or a viewer, and the owner reads it among the members', async () => {
    const app = await start();
    const { owner, orgId } = await staffed(app);
    const manager = await host(app, 'manager@example.com');
    const viewer = await host(app, 'viewer@example.com');

    const first = await send(
      app,
      'POST',
      `/organisations/${orgId}/members`,
      { email: manager.email, role: 'manager' },
      owner.token,
    );
    expect(first.status).toBe(201);
    expect(await first.json()).toEqual({ accountId: manager.id, email: manager.email, role: 'manager' });
    expect(
      (await send(app, 'POST', `/organisations/${orgId}/members`, { email: viewer.email, role: 'viewer' }, owner.token))
        .status,
    ).toBe(201);

    const read = await readOrganisation(app, orgId, owner);
    expect(read.members).toEqual([
      { accountId: manager.id, email: manager.email, role: 'manager' },
      { accountId: viewer.id, email: viewer.email, role: 'viewer' },
    ]);
  });

  it('finds the account whatever the case and spaces of the email it is given', async () => {
    const app = await start();
    const { owner, orgId } = await staffed(app);
    const manager = await host(app, 'manager@example.com');

    const response = await send(
      app,
      'POST',
      `/organisations/${orgId}/members`,
      { email: '  Manager@Example.COM ', role: 'viewer' },
      owner.token,
    );
    expect(response.status).toBe(201);
    expect(((await response.json()) as Member).accountId).toBe(manager.id);
  });

  it('changes the role of a member by adding it again, keeping its place in the list', async () => {
    const app = await start();
    const { owner, orgId } = await staffed(app);
    const first = await host(app, 'first@example.com');
    const second = await host(app, 'second@example.com');
    await bring(app, owner, orgId, first, 'viewer');
    await bring(app, owner, orgId, second, 'manager');

    const again = await send(
      app,
      'POST',
      `/organisations/${orgId}/members`,
      { email: first.email, role: 'manager' },
      owner.token,
    );
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ accountId: first.id, email: first.email, role: 'manager' });

    const read = await readOrganisation(app, orgId, owner);
    expect(read.members.map(member => [member.accountId, member.role])).toEqual([
      [first.id, 'manager'],
      [second.id, 'manager'],
    ]);
  });

  it('refuses a role other than manager or viewer, with 422', async () => {
    const app = await start();
    const { owner, orgId } = await staffed(app);
    const other = await host(app, 'other@example.com');

    for (const role of ['owner', 'host', 'Manager', '']) {
      const response = await send(
        app,
        'POST',
        `/organisations/${orgId}/members`,
        { email: other.email, role },
        owner.token,
      );
      expect(response.status).toBe(422);
    }
    expect((await readOrganisation(app, orgId, owner)).members).toEqual([]);
  });

  it('refuses an email with no account, with 404', async () => {
    const app = await start();
    const { owner, orgId } = await staffed(app);

    const response = await send(
      app,
      'POST',
      `/organisations/${orgId}/members`,
      { email: 'nobody@example.com', role: 'viewer' },
      owner.token,
    );
    expect(response.status).toBe(404);
  });

  it('refuses the owner, which is no member, with 422', async () => {
    const app = await start();
    const { owner, orgId } = await staffed(app);

    const response = await send(
      app,
      'POST',
      `/organisations/${orgId}/members`,
      { email: owner.email, role: 'manager' },
      owner.token,
    );
    expect(response.status).toBe(422);
    expect((await readOrganisation(app, orgId, owner)).members).toEqual([]);
  });

  it('is refused to a member, who sees the organisation but does not own it, with 403', async () => {
    const app = await start();
    const { owner, orgId } = await staffed(app);
    const manager = await host(app, 'manager@example.com');
    const other = await host(app, 'other@example.com');
    await bring(app, owner, orgId, manager, 'manager');

    const response = await send(
      app,
      'POST',
      `/organisations/${orgId}/members`,
      { email: other.email, role: 'viewer' },
      manager.token,
    );
    expect(response.status).toBe(403);
    expect((await readOrganisation(app, orgId, owner)).members.map(member => member.accountId)).toEqual([manager.id]);
  });

  it('is hidden from anyone else, as if the organisation did not exist, and refused without a token', async () => {
    const app = await start();
    const { orgId } = await staffed(app);
    const stranger = await host(app, 'stranger@example.com');
    const other = await host(app, 'other@example.com');

    expect(
      (
        await send(
          app,
          'POST',
          `/organisations/${orgId}/members`,
          { email: other.email, role: 'viewer' },
          stranger.token,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await send(
          app,
          'POST',
          `/organisations/${randomUUID()}/members`,
          { email: other.email, role: 'viewer' },
          stranger.token,
        )
      ).status,
    ).toBe(404);
    expect(
      (await send(app, 'POST', `/organisations/${orgId}/members`, { email: other.email, role: 'viewer' })).status,
    ).toBe(401);
  });
});

describe('taking a member out', () => {
  it('removes a member, who is no longer in the organisation', async () => {
    const app = await start();
    const { owner, orgId } = await staffed(app);
    const manager = await host(app, 'manager@example.com');
    await bring(app, owner, orgId, manager, 'manager');

    const response = await send(
      app,
      'POST',
      `/organisations/${orgId}/members/${manager.id}/remove`,
      undefined,
      owner.token,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ accountId: manager.id });
    expect((await readOrganisation(app, orgId, owner)).members).toEqual([]);
  });

  it('answers 404 for an account that is not a member, including the owner', async () => {
    const app = await start();
    const { owner, orgId } = await staffed(app);
    const stranger = await host(app, 'stranger@example.com');

    expect(
      (await send(app, 'POST', `/organisations/${orgId}/members/${stranger.id}/remove`, undefined, owner.token)).status,
    ).toBe(404);
    expect(
      (await send(app, 'POST', `/organisations/${orgId}/members/${owner.id}/remove`, undefined, owner.token)).status,
    ).toBe(404);
  });

  it('is refused to a member with 403, and hidden from anyone else with 404', async () => {
    const app = await start();
    const { owner, orgId } = await staffed(app);
    const manager = await host(app, 'manager@example.com');
    const viewer = await host(app, 'viewer@example.com');
    const stranger = await host(app, 'stranger@example.com');
    await bring(app, owner, orgId, manager, 'manager');
    await bring(app, owner, orgId, viewer, 'viewer');

    expect(
      (await send(app, 'POST', `/organisations/${orgId}/members/${viewer.id}/remove`, undefined, manager.token)).status,
    ).toBe(403);
    expect(
      (await send(app, 'POST', `/organisations/${orgId}/members/${viewer.id}/remove`, undefined, stranger.token))
        .status,
    ).toBe(404);
    expect((await readOrganisation(app, orgId, owner)).members.map(member => member.accountId)).toEqual([
      manager.id,
      viewer.id,
    ]);
  });
});

describe('reading an organisation with its members', () => {
  it('lets its members read it, with its listings and members, and hides it once they are removed', async () => {
    const app = await start();
    const { owner, orgId, listingId } = await staffed(app);
    const manager = await host(app, 'manager@example.com');
    const viewer = await host(app, 'viewer@example.com');
    await bring(app, owner, orgId, manager, 'manager');
    await bring(app, owner, orgId, viewer, 'viewer');

    for (const member of [manager, viewer]) {
      const read = await readOrganisation(app, orgId, member);
      expect(read.ownerId).toBe(owner.id);
      expect(read.listingIds).toEqual([listingId]);
      expect(read.members.map(entry => entry.accountId)).toEqual([manager.id, viewer.id]);
    }

    await send(app, 'POST', `/organisations/${orgId}/members/${viewer.id}/remove`, undefined, owner.token);
    expect((await send(app, 'GET', `/organisations/${orgId}`, undefined, viewer.token)).status).toBe(404);
  });

  it('keeps /organisations/mine to the organisations an account owns', async () => {
    const app = await start();
    const { owner, orgId } = await staffed(app);
    const manager = await host(app, 'manager@example.com');
    await bring(app, owner, orgId, manager, 'manager');

    const response = await send(app, 'GET', '/organisations/mine', undefined, manager.token);
    expect(await response.json()).toEqual([]);
  });
});

describe('what a manager does on the listings of an organisation', () => {
  it('does everything the host may do on them, the calendar, prices and the rest', async () => {
    const app = await start();
    const { owner, orgId, listingId } = await staffed(app);
    const manager = await host(app, 'manager@example.com');
    await bring(app, owner, orgId, manager, 'manager');
    const token = manager.token;

    expect((await send(app, 'PUT', `/listings/${listingId}`, { ...DESCRIPTION, title: 'Renamed' }, token)).status).toBe(
      200,
    );
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/stay-limits`, { minNights: 2, maxNights: 20 }, token)).status,
    ).toBe(200);
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/booking-window`, { minNoticeDays: 1, maxAdvanceDays: 90 }, token))
        .status,
    ).toBe(200);
    expect(
      (
        await send(
          app,
          'PUT',
          `/listings/${listingId}/arrival-days`,
          { checkInDays: ['friday'], checkOutDays: ['monday'] },
          token,
        )
      ).status,
    ).toBe(200);
    expect((await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, token)).status).toBe(
      200,
    );
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/tourist-tax`, { perGuestPerNight: 200 }, token)).status,
    ).toBe(200);
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/discounts`, { weeklyPercent: 5, monthlyPercent: 10 }, token))
        .status,
    ).toBe(200);
    expect((await send(app, 'PUT', `/listings/${listingId}/amenities`, { amenities: [] }, token)).status).toBe(200);
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/location`, { latitude: 38.7, longitude: -9.1 }, token)).status,
    ).toBe(200);
    expect((await send(app, 'PUT', `/listings/${listingId}/house-rules`, HOUSE_RULES, token)).status).toBe(200);
    expect(
      (
        await send(
          app,
          'POST',
          `/listings/${listingId}/seasonal-prices`,
          { from: daysFromToday(10), to: daysFromToday(12), nightlyPrice: 15000 },
          token,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await send(
          app,
          'POST',
          `/listings/${listingId}/seasonal-prices/clear`,
          { from: daysFromToday(10), to: daysFromToday(11) },
          token,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await send(
          app,
          'POST',
          `/listings/${listingId}/block`,
          { from: daysFromToday(20), to: daysFromToday(22) },
          token,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await send(
          app,
          'POST',
          `/listings/${listingId}/unblock`,
          { from: daysFromToday(20), to: daysFromToday(21) },
          token,
        )
      ).status,
    ).toBe(200);

    const calendar = await send(
      app,
      'GET',
      `/listings/${listingId}/calendar?from=${daysFromToday(20)}&to=${daysFromToday(22)}`,
      undefined,
      token,
    );
    expect(((await calendar.json()) as { available: boolean }[]).map(day => day.available)).toEqual([true, false]);
    expect((await send(app, 'POST', `/listings/${listingId}/suspend`, undefined, token)).status).toBe(200);
    expect((await send(app, 'POST', `/listings/${listingId}/publish`, undefined, token)).status).toBe(200);
    expect((await send(app, 'POST', `/listings/${listingId}/archive`, undefined, token)).status).toBe(200);
  });

  it('publishes a draft of the organisation, which its owner sees the same way', async () => {
    const app = await start();
    const { owner, orgId } = await staffed(app);
    const manager = await host(app, 'manager@example.com');
    await bring(app, owner, orgId, manager, 'manager');
    const draftId = await draft(app, owner, 'Draft');
    await moveIn(app, owner, draftId, orgId);

    expect((await send(app, 'POST', `/listings/${draftId}/publish`, undefined, manager.token)).status).toBe(200);
    const read = await send(app, 'GET', `/listings/${draftId}`, undefined, manager.token);
    expect(await read.json()).toMatchObject({ status: 'published', hostId: owner.id, organisationId: orgId });
  });

  it('is refused the bulk changes of /hosts/me, which cover the listings their account hosts', async () => {
    const app = await start();
    const { owner, orgId, listingId } = await staffed(app);
    const manager = await host(app, 'manager@example.com');
    await bring(app, owner, orgId, manager, 'manager');
    const body = { listingIds: [listingId], from: daysFromToday(20), to: daysFromToday(21) };

    expect((await send(app, 'POST', '/hosts/me/block', body, manager.token)).status).toBe(403);
    expect(
      (await send(app, 'POST', '/hosts/me/seasonal-prices', { ...body, nightlyPrice: 15000 }, manager.token)).status,
    ).toBe(403);
    const dashboard = `/hosts/me/bookings?from=${daysFromToday(1)}&to=${daysFromToday(30)}`;
    expect(await (await send(app, 'GET', dashboard, undefined, manager.token)).json()).toEqual([]);
    expect((await send(app, 'POST', '/hosts/me/block', body, owner.token)).status).toBe(200);
  });

  it('is refused moving a listing into an organisation, which only the host of the listing may do', async () => {
    const app = await start();
    const { owner, orgId } = await staffed(app);
    const manager = await host(app, 'manager@example.com');
    await bring(app, owner, orgId, manager, 'manager');
    const other = await organisation(app, manager, 'Their own');
    const loose = await published(app, owner, 'Loose');

    expect(
      (await send(app, 'POST', `/listings/${loose}/move-to-organisation`, { organisationId: other }, manager.token))
        .status,
    ).toBe(403);
    expect(
      (await send(app, 'POST', `/listings/${loose}/move-to-organisation`, { organisationId: orgId }, manager.token))
        .status,
    ).toBe(403);
  });
});

describe('what a viewer reads on the listings of an organisation', () => {
  it('reads the drafts, calendars, prices and bookings of them, and changes nothing', async () => {
    const app = await start();
    const { owner, orgId, listingId } = await staffed(app);
    const viewer = await host(app, 'viewer@example.com');
    await bring(app, owner, orgId, viewer, 'viewer');
    const draftId = await draft(app, owner, 'Draft');
    await moveIn(app, owner, draftId, orgId);

    for (const id of [listingId, draftId]) {
      expect((await send(app, 'GET', `/listings/${id}`, undefined, viewer.token)).status).toBe(200);
      expect(
        (
          await send(
            app,
            'GET',
            `/listings/${id}/calendar?from=${daysFromToday(1)}&to=${daysFromToday(3)}`,
            undefined,
            viewer.token,
          )
        ).status,
      ).toBe(200);
      expect(
        (
          await send(
            app,
            'GET',
            `/listings/${id}/prices?from=${daysFromToday(1)}&to=${daysFromToday(3)}`,
            undefined,
            viewer.token,
          )
        ).status,
      ).toBe(200);
      expect((await send(app, 'GET', `/listings/${id}/bookings`, undefined, viewer.token)).status).toBe(200);
    }

    expect((await send(app, 'POST', `/listings/${draftId}/publish`, undefined, viewer.token)).status).toBe(403);
    expect((await send(app, 'POST', `/listings/${listingId}/suspend`, undefined, viewer.token)).status).toBe(403);
    expect((await send(app, 'PUT', `/listings/${listingId}/amenities`, { amenities: [] }, viewer.token)).status).toBe(
      403,
    );
    expect(
      (
        await send(
          app,
          'POST',
          `/listings/${listingId}/block`,
          { from: daysFromToday(20), to: daysFromToday(21) },
          viewer.token,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await send(
          app,
          'POST',
          `/listings/${listingId}/seasonal-prices`,
          { from: daysFromToday(20), to: daysFromToday(21), nightlyPrice: 15000 },
          viewer.token,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await send(
          app,
          'POST',
          `/hosts/me/block`,
          { listingIds: [listingId], from: daysFromToday(20), to: daysFromToday(21) },
          viewer.token,
        )
      ).status,
    ).toBe(403);
  });

  it('is refused the drafts and the bookings of an organisation it is not a member of', async () => {
    const app = await start();
    const { owner, orgId, listingId } = await staffed(app);
    const stranger = await host(app, 'stranger@example.com');
    const draftId = await draft(app, owner, 'Draft');
    await moveIn(app, owner, draftId, orgId);

    expect((await send(app, 'GET', `/listings/${draftId}`, undefined, stranger.token)).status).toBe(404);
    expect((await send(app, 'GET', `/listings/${listingId}/bookings`, undefined, stranger.token)).status).toBe(403);
    expect((await send(app, 'POST', `/listings/${listingId}/suspend`, undefined, stranger.token)).status).toBe(403);
  });
});

describe('a change of membership, which takes effect at once', () => {
  it('ends what a removed member could do, and what a demoted manager could do', async () => {
    const app = await start();
    const { owner, orgId, listingId } = await staffed(app);
    const manager = await host(app, 'manager@example.com');
    const removed = await host(app, 'removed@example.com');
    await bring(app, owner, orgId, manager, 'manager');
    await bring(app, owner, orgId, removed, 'manager');
    const draftId = await draft(app, owner, 'Draft');
    await moveIn(app, owner, draftId, orgId);

    expect((await send(app, 'POST', `/listings/${listingId}/suspend`, undefined, removed.token)).status).toBe(200);
    expect((await send(app, 'POST', `/listings/${listingId}/publish`, undefined, removed.token)).status).toBe(200);
    expect(
      (await send(app, 'POST', `/organisations/${orgId}/members/${removed.id}/remove`, undefined, owner.token)).status,
    ).toBe(200);
    expect((await send(app, 'POST', `/listings/${listingId}/suspend`, undefined, removed.token)).status).toBe(403);
    expect((await send(app, 'GET', `/listings/${draftId}`, undefined, removed.token)).status).toBe(404);
    expect(await (await send(app, 'GET', '/listings/mine', undefined, removed.token)).json()).toEqual([]);

    expect(
      (
        await send(
          app,
          'POST',
          `/organisations/${orgId}/members`,
          { email: manager.email, role: 'viewer' },
          owner.token,
        )
      ).status,
    ).toBe(200);
    expect((await send(app, 'POST', `/listings/${draftId}/publish`, undefined, manager.token)).status).toBe(403);
    expect((await send(app, 'GET', `/listings/${draftId}`, undefined, manager.token)).status).toBe(200);
    expect((await send(app, 'POST', `/listings/${listingId}/suspend`, undefined, manager.token)).status).toBe(403);
  });

  it('gives a removed member no more of the bookings or the contacts of the listing', async () => {
    const app = await start();
    const { owner, orgId, listingId } = await staffed(app);
    const viewer = await host(app, 'viewer@example.com');
    await bring(app, owner, orgId, viewer, 'viewer');
    const booker = await traveller(app);
    const bookingId = await quoteAndBook(app, booker, listingId);
    expect(bookingId.status).toBe(201);

    expect((await send(app, 'GET', `/listings/${listingId}/bookings`, undefined, viewer.token)).status).toBe(200);
    expect(
      ((await (await send(app, 'GET', `/bookings/${bookingId.id}`, undefined, viewer.token)).json()) as Booking)
        .contact,
    ).toEqual({ email: booker.email });

    await send(app, 'POST', `/organisations/${orgId}/members/${viewer.id}/remove`, undefined, owner.token);
    expect((await send(app, 'GET', `/listings/${listingId}/bookings`, undefined, viewer.token)).status).toBe(403);
    expect((await send(app, 'GET', `/bookings/${bookingId.id}`, undefined, viewer.token)).status).toBe(404);
  });
});

describe('the listings of an organisation in /listings/mine', () => {
  it('lists the listings of the organisations a host is a member of, drafts included', async () => {
    const app = await start();
    const { owner, orgId, listingId } = await staffed(app);
    const manager = await host(app, 'manager@example.com');
    const outsider = await host(app, 'outsider@example.com');
    await bring(app, owner, orgId, manager, 'manager');
    const draftId = await draft(app, owner, 'Draft');
    await moveIn(app, owner, draftId, orgId);
    const own = await published(app, manager, 'Own');

    const listed = (await (await send(app, 'GET', '/listings/mine', undefined, manager.token)).json()) as {
      id: string;
      hostId: string;
    }[];
    expect(listed.map(listing => listing.id).sort()).toEqual([listingId, draftId, own].sort());
    expect(listed.filter(listing => listing.id !== own).every(listing => listing.hostId === owner.id)).toBe(true);
    expect(await (await send(app, 'GET', '/listings/mine', undefined, outsider.token)).json()).toEqual([]);
  });
});

describe('bookings of the listings of an organisation', () => {
  it('lets a manager accept, decline and cancel as the host, and a viewer only read', async () => {
    const app = await start();
    const { owner, orgId } = await staffed(app);
    const manager = await host(app, 'manager@example.com');
    const viewer = await host(app, 'viewer@example.com');
    await bring(app, owner, orgId, manager, 'manager');
    await bring(app, owner, orgId, viewer, 'viewer');
    const listingId = await published(app, owner, 'Requests');
    await moveIn(app, owner, listingId, orgId);
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, owner.token)).status,
    ).toBe(200);
    const booker = await traveller(app);
    const first = await quoteAndBook(app, booker, listingId, 10, 12);
    const second = await quoteAndBook(app, booker, listingId, 20, 22);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);

    expect((await send(app, 'POST', `/bookings/${first.id}/accept`, undefined, viewer.token)).status).toBe(403);
    const accepted = await send(app, 'POST', `/bookings/${first.id}/accept`, undefined, manager.token);
    expect(accepted.status).toBe(200);
    expect(((await accepted.json()) as Booking).status).toBe('confirmed');
    expect((await send(app, 'POST', `/bookings/${second.id}/decline`, undefined, manager.token)).status).toBe(200);

    const cancelled = await send(app, 'POST', `/bookings/${first.id}/cancel`, undefined, manager.token);
    expect(cancelled.status).toBe(200);
    expect(((await cancelled.json()) as Booking).cancellation?.by).toBe('host');
  });

  it('shows the traveller’s contact and the history to a manager and a viewer alike', async () => {
    const app = await start();
    const { owner, orgId, listingId } = await staffed(app);
    const viewer = await host(app, 'viewer@example.com');
    await bring(app, owner, orgId, viewer, 'viewer');
    const booker = await traveller(app);
    const booked = await quoteAndBook(app, booker, listingId);

    for (const reader of [owner, viewer]) {
      const read = (await (
        await send(app, 'GET', `/bookings/${booked.id}`, undefined, reader.token)
      ).json()) as Booking;
      expect(read.contact).toEqual({ email: booker.email });
      const history = await send(app, 'GET', `/bookings/${booked.id}/history`, undefined, reader.token);
      expect(history.status).toBe(200);
    }
  });

  it('is refused a viewer’s or a stranger’s cancellation, with 403 and 404', async () => {
    const app = await start();
    const { owner, orgId, listingId } = await staffed(app);
    const viewer = await host(app, 'viewer@example.com');
    const stranger = await host(app, 'stranger@example.com');
    await bring(app, owner, orgId, viewer, 'viewer');
    const booked = await quoteAndBook(app, await traveller(app), listingId);

    expect((await send(app, 'POST', `/bookings/${booked.id}/cancel`, undefined, viewer.token)).status).toBe(403);
    expect((await send(app, 'POST', `/bookings/${booked.id}/cancel`, undefined, stranger.token)).status).toBe(404);
  });

  it('is refused a change of its dates to a manager, who is not its traveller', async () => {
    const app = await start();
    const { owner, orgId, listingId } = await staffed(app);
    const manager = await host(app, 'manager@example.com');
    await bring(app, owner, orgId, manager, 'manager');
    const booked = await quoteAndBook(app, await traveller(app), listingId);

    const response = await send(
      app,
      'POST',
      `/bookings/${booked.id}/change-dates`,
      { checkIn: daysFromToday(30), checkOut: daysFromToday(32) },
      manager.token,
    );
    expect(response.status).toBe(403);
  });
});

describe('a member as a traveller', () => {
  it('quotes and books an organisation’s listing like any traveller', async () => {
    const app = await start();
    const { owner, orgId, listingId } = await staffed(app);
    const manager = await host(app, 'manager@example.com');
    const viewer = await host(app, 'viewer@example.com');
    await bring(app, owner, orgId, manager, 'manager');
    await bring(app, owner, orgId, viewer, 'viewer');

    expect((await quoteAndBook(app, manager, listingId, 10, 12)).status).toBe(201);
    expect((await quoteAndBook(app, viewer, listingId, 20, 22)).status).toBe(201);
  });

  it('does not decide a request of its own booking, even as a manager of its listing', async () => {
    const app = await start();
    const { owner, orgId } = await staffed(app);
    const manager = await host(app, 'manager@example.com');
    await bring(app, owner, orgId, manager, 'manager');
    const listingId = await published(app, owner, 'Requests');
    await moveIn(app, owner, listingId, orgId);
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, owner.token)).status,
    ).toBe(200);
    const own = await quoteAndBook(app, manager, listingId);
    expect(own.status).toBe(201);

    expect((await send(app, 'POST', `/bookings/${own.id}/accept`, undefined, manager.token)).status).toBe(403);
    expect((await send(app, 'POST', `/bookings/${own.id}/accept`, undefined, owner.token)).status).toBe(200);
  });

  it('is refused a quote for the stay of its listing, as the host is', async () => {
    const app = await start();
    const { owner, listingId } = await staffed(app);

    const response = await send(
      app,
      'POST',
      '/quotes',
      { listingId, checkIn: daysFromToday(10), checkOut: daysFromToday(13), guests: 2 },
      owner.token,
    );
    expect(response.status).toBe(403);
  });
});
