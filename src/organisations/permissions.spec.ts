import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application, createApplication } from '../app';

interface Reply {
  status: number;
  // The bodies are read loosely here: each test checks the shape it asserts on.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

interface Account {
  id: string;
  email: string;
  token: string;
}

const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'flexible',
};

const DAY_MS = 86_400_000;
/** The date `days` days from today, as `YYYY-MM-DD`, in UTC: the day the server counts from. */
const daysFromToday = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

describe('what an organisation member may do', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-permissions-'));
    databasePath = join(folder, 'openstay.db');
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    rmSync(folder, { recursive: true, force: true });
  });

  async function start(): Promise<Application> {
    app = await createApplication({ databasePath });
    await app.start(0);
    return app;
  }

  async function request(
    method: string,
    path: string,
    { body, token }: { body?: unknown; token?: string } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  let accountCount = 0;
  async function accountWith(roles: string[]): Promise<Account> {
    const email = `perm${++accountCount}@example.com`;
    const created = await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } });
    expect(created.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return { id: created.body.id as string, email, token: signedIn.body.token as string };
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  /** Creates a listing for `token`, leaves it a draft, and returns its id. */
  async function draftIn(token: string): Promise<string> {
    const created = await request('POST', '/listings', { token, body: DESCRIPTION });
    expect(created.status).toBe(201);
    return created.body.id as string;
  }

  /** Creates a listing for `token`, publishes it, and returns its id. */
  async function listingIn(token: string, mode: 'instant' | 'request' = 'instant'): Promise<string> {
    const id = await draftIn(token);
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    expect((await request('PUT', `/listings/${id}/booking-mode`, { token, body: { mode } })).status).toBe(200);
    return id;
  }

  async function organisationOf(owner: Account): Promise<string> {
    const created = await request('POST', '/organisations', { token: owner.token, body: { name: 'Harbour Stays' } });
    expect(created.status).toBe(201);
    return created.body.id as string;
  }

  async function addMember(organisation: string, owner: Account, member: Account, role: string): Promise<void> {
    const added = await request('POST', `/organisations/${organisation}/members`, {
      token: owner.token,
      body: { email: member.email, role },
    });
    expect(added.status).toBeLessThan(300);
  }

  /** The world these tests share: an owner with an organisation holding a published listing and a draft, and a listing outside it. */
  async function world() {
    await start();
    const owner = await host();
    const organisation = await organisationOf(owner);
    const listing = await listingIn(owner.token);
    const draft = await draftIn(owner.token);
    expect(
      (
        await request('POST', `/listings/${listing}/move-to-organisation`, {
          token: owner.token,
          body: { organisationId: organisation },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request('POST', `/listings/${draft}/move-to-organisation`, {
          token: owner.token,
          body: { organisationId: organisation },
        })
      ).status,
    ).toBe(200);
    const outside = await listingIn(owner.token);
    return { owner, organisation, listing, draft, outside };
  }

  /** A stay that starts in `startsIn` days, booked by `token` as a quote then a booking, and the booking's id. */
  async function bookedStay(token: string, listing: string, startsIn = 10): Promise<string> {
    const asked = await request('POST', '/quotes', {
      token,
      body: { listingId: listing, checkIn: daysFromToday(startsIn), checkOut: daysFromToday(startsIn + 2), guests: 2 },
    });
    expect(asked.status).toBe(201);
    const booked = await request('POST', '/bookings', { token, body: { quoteId: asked.body.id } });
    expect(booked.status).toBe(201);
    return booked.body.id as string;
  }

  describe('a manager', () => {
    it('changes the listings of the organisation as their host may', async () => {
      const { owner, organisation, listing, draft } = await world();
      const manager = await host();
      await addMember(organisation, owner, manager, 'manager');
      const { token } = manager;
      const changes: [string, string, unknown][] = [
        ['PUT', `/listings/${listing}`, { ...DESCRIPTION, title: 'Renamed' }],
        ['PUT', `/listings/${listing}/booking-mode`, { mode: 'request' }],
        ['PUT', `/listings/${listing}/tourist-tax`, { perGuestPerNight: 100 }],
        ['PUT', `/listings/${listing}/discounts`, { weeklyPercent: 5, monthlyPercent: 10 }],
        ['PUT', `/listings/${listing}/amenities`, { amenities: ['wifi'] }],
        ['PUT', `/listings/${listing}/location`, { latitude: 38.7, longitude: -9.1 }],
        ['PUT', `/listings/${listing}/booking-window`, { minNoticeDays: 1, maxAdvanceDays: 300 }],
        ['PUT', `/listings/${listing}/arrival-days`, { checkInDays: ['monday'], checkOutDays: ['friday'] }],
        [
          'PUT',
          `/listings/${listing}/house-rules`,
          { pets: true, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
        ],
        ['PUT', `/listings/${listing}/stay-limits`, { minNights: 1, maxNights: 14 }],
        ['POST', `/listings/${listing}/block`, { from: daysFromToday(30), to: daysFromToday(31) }],
        ['POST', `/listings/${listing}/unblock`, { from: daysFromToday(30), to: daysFromToday(31) }],
        [
          'POST',
          `/listings/${listing}/seasonal-prices`,
          { from: daysFromToday(40), to: daysFromToday(42), nightlyPrice: 15000 },
        ],
        ['POST', `/listings/${listing}/seasonal-prices/clear`, { from: daysFromToday(40), to: daysFromToday(42) }],
        ['POST', `/listings/${draft}/publish`, undefined],
        ['POST', `/listings/${draft}/suspend`, undefined],
        ['POST', `/listings/${draft}/publish`, undefined],
        ['POST', `/listings/${draft}/archive`, undefined],
      ];
      for (const [method, path, body] of changes) {
        const reply = await request(method, path, { token, body });
        expect({ path, status: reply.status }).toEqual({ path, status: 200 });
      }
      expect((await request('GET', `/listings/${listing}`, { token })).body).toMatchObject({
        title: 'Renamed',
        bookingMode: 'request',
        organisationId: organisation,
      });
    });

    it('reads the drafts, calendars, bookings, history and the traveller contact of the organisation', async () => {
      const { owner, organisation, listing, draft } = await world();
      const manager = await host();
      const travellerAccount = await traveller();
      await addMember(organisation, owner, manager, 'manager');
      const booking = await bookedStay(travellerAccount.token, listing);

      expect((await request('GET', `/listings/${draft}`, { token: manager.token })).status).toBe(200);
      expect(
        (
          await request('GET', `/listings/${draft}/calendar?from=${daysFromToday(1)}&to=${daysFromToday(3)}`, {
            token: manager.token,
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await request('GET', `/listings/${listing}/prices?from=${daysFromToday(1)}&to=${daysFromToday(3)}`, {
            token: manager.token,
          })
        ).status,
      ).toBe(200);
      const bookings = await request('GET', `/listings/${listing}/bookings`, { token: manager.token });
      expect(bookings.status).toBe(200);
      expect(bookings.body.map((b: { id: string }) => b.id)).toEqual([booking]);
      const read = await request('GET', `/bookings/${booking}`, { token: manager.token });
      expect(read.status).toBe(200);
      expect(read.body.contact).toEqual({ email: travellerAccount.email });
      expect((await request('GET', `/bookings/${booking}/history`, { token: manager.token })).status).toBe(200);
    });

    it('accepts and declines waiting requests, and cancels a booking as its host, recorded as the manager', async () => {
      const { owner, organisation, listing } = await world();
      await request('PUT', `/listings/${listing}/booking-mode`, { token: owner.token, body: { mode: 'request' } });
      const manager = await host();
      const travellerAccount = await traveller();
      await addMember(organisation, owner, manager, 'manager');

      const accepted = await bookedStay(travellerAccount.token, listing, 10);
      const declined = await bookedStay(travellerAccount.token, listing, 20);
      expect((await request('POST', `/bookings/${accepted}/accept`, { token: manager.token })).body.status).toBe(
        'confirmed',
      );
      expect((await request('POST', `/bookings/${declined}/decline`, { token: manager.token })).body.status).toBe(
        'declined',
      );

      const cancelled = await request('POST', `/bookings/${accepted}/cancel`, { token: manager.token });
      expect(cancelled.status).toBe(200);
      expect(cancelled.body.status).toBe('cancelled');
      const history = await request('GET', `/bookings/${accepted}/history`, { token: owner.token });
      expect(history.body.at(-1)).toMatchObject({ status: 'cancelled', by: manager.id });
    });
  });

  describe('a viewer', () => {
    it('reads what a manager reads, and changes nothing', async () => {
      const { owner, organisation, listing, draft } = await world();
      await request('PUT', `/listings/${listing}/booking-mode`, { token: owner.token, body: { mode: 'request' } });
      const viewer = await traveller();
      const travellerAccount = await traveller();
      await addMember(organisation, owner, viewer, 'viewer');
      const requested = await bookedStay(travellerAccount.token, listing, 10);
      const confirmed = await bookedStay(travellerAccount.token, listing, 20);
      await request('POST', `/bookings/${confirmed}/accept`, { token: owner.token });

      expect((await request('GET', `/listings/${draft}`, { token: viewer.token })).status).toBe(200);
      expect(
        (
          await request('GET', `/listings/${listing}/calendar?from=${daysFromToday(1)}&to=${daysFromToday(3)}`, {
            token: viewer.token,
          })
        ).status,
      ).toBe(200);
      expect((await request('GET', `/listings/${listing}/bookings`, { token: viewer.token })).status).toBe(200);
      expect((await request('GET', `/bookings/${confirmed}`, { token: viewer.token })).body.contact).toEqual({
        email: travellerAccount.email,
      });
      expect((await request('GET', `/bookings/${requested}/history`, { token: viewer.token })).status).toBe(200);

      expect(
        (await request('PUT', `/listings/${listing}`, { token: viewer.token, body: { ...DESCRIPTION, title: 'X' } }))
          .status,
      ).toBe(403);
      expect((await request('POST', `/listings/${draft}/publish`, { token: viewer.token })).status).toBe(403);
      expect(
        (
          await request('POST', `/listings/${listing}/block`, {
            token: viewer.token,
            body: { from: daysFromToday(30), to: daysFromToday(31) },
          })
        ).status,
      ).toBe(403);
      expect(
        (await request('PUT', `/listings/${listing}/booking-mode`, { token: viewer.token, body: { mode: 'instant' } }))
          .status,
      ).toBe(403);
      expect((await request('POST', `/bookings/${requested}/accept`, { token: viewer.token })).status).toBe(403);
      expect((await request('POST', `/bookings/${requested}/decline`, { token: viewer.token })).status).toBe(403);
      expect((await request('POST', `/bookings/${confirmed}/cancel`, { token: viewer.token })).status).toBe(403);
      expect((await request('GET', `/bookings/${confirmed}`, { token: owner.token })).body.status).toBe('confirmed');
    });

    it('may not change the dates of a booking, which only its traveller may', async () => {
      const { owner, organisation, listing } = await world();
      const viewer = await traveller();
      const travellerAccount = await traveller();
      await addMember(organisation, owner, viewer, 'viewer');
      const booking = await bookedStay(travellerAccount.token, listing);

      const moved = await request('POST', `/bookings/${booking}/change-dates`, {
        token: viewer.token,
        body: { checkIn: daysFromToday(12), checkOut: daysFromToday(14) },
      });
      expect(moved.status).toBe(403);
    });
  });

  describe('a change of role or membership', () => {
    it('takes effect at once: a manager made viewer loses what they lost', async () => {
      const { owner, organisation, listing } = await world();
      const member = await host();
      await addMember(organisation, owner, member, 'manager');
      expect(
        (await request('PUT', `/listings/${listing}`, { token: member.token, body: { ...DESCRIPTION, title: 'A' } }))
          .status,
      ).toBe(200);

      await addMember(organisation, owner, member, 'viewer');
      expect(
        (await request('PUT', `/listings/${listing}`, { token: member.token, body: { ...DESCRIPTION, title: 'B' } }))
          .status,
      ).toBe(403);
      expect((await request('GET', `/listings/${listing}`, { token: member.token })).status).toBe(200);
    });

    it('takes effect at once: a removed member sees no draft and changes nothing', async () => {
      const { owner, organisation, listing, draft } = await world();
      const member = await host();
      await addMember(organisation, owner, member, 'manager');
      expect((await request('GET', `/listings/${draft}`, { token: member.token })).status).toBe(200);

      await request('POST', `/organisations/${organisation}/members/${member.id}/remove`, { token: owner.token });
      expect((await request('GET', `/listings/${draft}`, { token: member.token })).status).toBe(404);
      expect((await request('GET', `/listings/${listing}`, { token: member.token })).status).toBe(200);
      expect(
        (await request('PUT', `/listings/${listing}`, { token: member.token, body: { ...DESCRIPTION, title: 'C' } }))
          .status,
      ).toBe(403);
      expect((await request('GET', `/listings/${listing}/bookings`, { token: member.token })).status).toBe(403);
    });

    it('takes effect at once: a removed member loses sight of the bookings they could read', async () => {
      const { owner, organisation, listing } = await world();
      const viewer = await traveller();
      const travellerAccount = await traveller();
      await addMember(organisation, owner, viewer, 'viewer');
      const booking = await bookedStay(travellerAccount.token, listing);
      expect((await request('GET', `/bookings/${booking}`, { token: viewer.token })).status).toBe(200);

      await request('POST', `/organisations/${organisation}/members/${viewer.id}/remove`, { token: owner.token });
      expect((await request('GET', `/bookings/${booking}`, { token: viewer.token })).status).toBe(404);
      expect((await request('GET', `/bookings/${booking}/history`, { token: viewer.token })).status).toBe(404);
    });
  });

  describe('everything else holds', () => {
    it("gives a member nothing over a listing outside the organisation, which stays its host's alone", async () => {
      const { owner, organisation, outside } = await world();
      const manager = await host();
      await addMember(organisation, owner, manager, 'manager');

      expect(
        (await request('PUT', `/listings/${outside}`, { token: manager.token, body: { ...DESCRIPTION, title: 'X' } }))
          .status,
      ).toBe(403);
      expect((await request('POST', `/listings/${outside}/suspend`, { token: manager.token })).status).toBe(403);
      expect((await request('GET', `/listings/${outside}/bookings`, { token: manager.token })).status).toBe(403);
      expect(
        (
          await request('POST', `/listings/${outside}/move-to-organisation`, {
            token: manager.token,
            body: { organisationId: organisation },
          })
        ).status,
      ).toBe(403);
      expect((await request('POST', `/listings/${outside}/suspend`, { token: owner.token })).status).toBe(200);
    });

    it("gives an outsider, or the host of another organisation, nothing over the organisation's listings", async () => {
      const { listing, draft } = await world();
      const outsider = await traveller();
      const otherHost = await host();

      for (const token of [outsider.token, otherHost.token]) {
        expect((await request('GET', `/listings/${draft}`, { token })).status).toBe(404);
        expect((await request('GET', `/listings/${listing}`, { token })).status).toBe(200);
        expect(
          (await request('PUT', `/listings/${listing}`, { token, body: { ...DESCRIPTION, title: 'X' } })).status,
        ).toBe(403);
        expect((await request('GET', `/listings/${listing}/bookings`, { token })).status).toBe(403);
      }
    });

    it('keeps the host routes to the listings the caller hosts', async () => {
      const { owner, organisation, listing } = await world();
      const manager = await host();
      const travellerAccount = await traveller();
      await addMember(organisation, owner, manager, 'manager');
      const booking = await bookedStay(travellerAccount.token, listing);
      const range = `from=${daysFromToday(1)}&to=${daysFromToday(20)}`;

      const blocked = { listingIds: [listing], from: daysFromToday(30), to: daysFromToday(31) };
      expect((await request('POST', '/hosts/me/block', { token: manager.token, body: blocked })).status).toBe(403);
      expect(
        (
          await request('POST', '/hosts/me/seasonal-prices', {
            token: manager.token,
            body: { listingIds: [listing], from: daysFromToday(40), to: daysFromToday(41), nightlyPrice: 1 },
          })
        ).status,
      ).toBe(403);
      expect((await request('POST', '/hosts/me/block', { token: owner.token, body: blocked })).status).toBe(200);

      const ownerBookings = await request('GET', `/hosts/me/bookings?${range}`, { token: owner.token });
      expect(ownerBookings.body.map((b: { id: string }) => b.id)).toEqual([booking]);
      const managerBookings = await request('GET', `/hosts/me/bookings?${range}`, { token: manager.token });
      expect(managerBookings).toEqual({ status: 200, body: [] });
    });

    it('lets a member quote and book the listing like any traveller, and not their own draft', async () => {
      const { owner, organisation, listing, draft } = await world();
      const manager = await host();
      const viewer = await traveller();
      await addMember(organisation, owner, manager, 'manager');
      await addMember(organisation, owner, viewer, 'viewer');

      expect(
        (
          await request('POST', '/quotes', {
            token: viewer.token,
            body: { listingId: draft, checkIn: daysFromToday(10), checkOut: daysFromToday(12), guests: 2 },
          })
        ).status,
      ).toBe(404);
      const quoted = await request('POST', '/quotes', {
        token: viewer.token,
        body: { listingId: listing, checkIn: daysFromToday(10), checkOut: daysFromToday(12), guests: 2 },
      });
      expect(quoted.status).toBe(201);
      expect(
        (await request('POST', '/bookings', { token: viewer.token, body: { quoteId: quoted.body.id } })).status,
      ).toBe(201);

      const held = await request('POST', '/holds', {
        token: manager.token,
        body: { listingId: listing, checkIn: daysFromToday(30), checkOut: daysFromToday(32), guests: 2 },
      });
      expect(held.status).toBe(201);
      expect(
        (
          await request('POST', '/quotes', {
            token: owner.token,
            body: { listingId: listing, checkIn: daysFromToday(40), checkOut: daysFromToday(42), guests: 2 },
          })
        ).status,
      ).toBe(403);
    });

    it("lists to a member the organisation's listings with their own, and to an outsider nothing", async () => {
      const { owner, organisation, listing, draft, outside } = await world();
      const manager = await host();
      const viewer = await traveller();
      const outsider = await traveller();
      await addMember(organisation, owner, manager, 'manager');
      await addMember(organisation, owner, viewer, 'viewer');

      const ids = async (token: string) =>
        ((await request('GET', '/listings/mine', { token })).body as { id: string }[]).map(l => l.id).sort();
      expect(await ids(owner.token)).toEqual([listing, draft, outside].sort());
      expect(await ids(manager.token)).toEqual([listing, draft].sort());
      expect(await ids(viewer.token)).toEqual([listing, draft].sort());
      expect((await request('GET', '/listings/mine', { token: outsider.token })).status).toBe(403);
    });

    it('lets a cancelling traveller cancel, but not a viewer of their booking', async () => {
      const { owner, organisation, listing } = await world();
      const viewer = await traveller();
      const travellerAccount = await traveller();
      await addMember(organisation, owner, viewer, 'viewer');
      const booking = await bookedStay(travellerAccount.token, listing);

      expect((await request('POST', `/bookings/${booking}/cancel`, { token: viewer.token })).status).toBe(403);
      expect((await request('POST', `/bookings/${booking}/cancel`, { token: travellerAccount.token })).status).toBe(
        200,
      );
    });
  });
});
