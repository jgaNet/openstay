import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application, createApplication } from '../app';
import { openDatabase } from '../database';
import { DAYS_OF_WEEK } from '../listings/arrival-days';
import { OrganisationStore } from './organisation-store';

interface Reply {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
  body: any;
}

interface Signed {
  id: string;
  email: string;
  token: string;
}

const PASSWORD = 'correct horse';
const description = {
  title: 'Sunny loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};
const DAY_MS = 24 * 60 * 60 * 1000;
/** `YYYY-MM-DD` for the day `days` after today, in UTC. */
const day = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

describe('collaborators and permissions', () => {
  let app: Application;
  let owner: Signed;
  let otherHost: Signed;
  let manager: Signed;
  let viewer: Signed;
  let traveller: Signed;
  let organisation: string;

  async function start(): Promise<Application> {
    const started = await createApplication({ databasePath: ':memory:' });
    await started.start(0);
    return started;
  }

  async function send(method: string, path: string, body?: unknown, token?: string): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app.address}/${app.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  }

  async function signIn(email: string, roles: string[]): Promise<Signed> {
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, email, token: login.body.token };
  }

  /** A draft of `signed`'s, in the organisation when `inOrganisation`; `published` puts it on sale too. */
  async function listing(signed: Signed = owner, { published = false, inOrganisation = true } = {}): Promise<string> {
    const id = (await send('POST', '/listings', { ...description, title: `Place ${Math.random()}` }, signed.token)).body
      .id;
    await send('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 300 }, signed.token);
    if (published) {
      await send('POST', `/listings/${id}/publish`, undefined, signed.token);
    }
    if (inOrganisation) {
      expect(
        (await send('POST', `/listings/${id}/move-to-organisation`, { organisationId: organisation }, signed.token))
          .status,
      ).toBe(200);
    }
    return id;
  }

  /** Adds `signed` to the organisation in `role`, as the owner does. */
  const addMember = (who: Signed, role: string, token = owner.token, org = organisation) =>
    send('POST', `/organisations/${org}/members`, { email: who.email, role }, token);

  const readOrganisation = (token?: string) => send('GET', `/organisations/${organisation}`, undefined, token);
  const readListing = (id: string, token?: string) => send('GET', `/listings/${id}`, undefined, token);
  const change = (id: string, path: string, body: unknown, token?: string) =>
    send('PUT', `/listings/${id}/${path}`, body, token);

  /** A booking of `id` by `signed`, for the nights of the next days, stays requested or confirmed as the mode says. */
  async function stay(id: string, signed: Signed = traveller, from = 10, nights = 2): Promise<string> {
    const quote = await send(
      'POST',
      '/quotes',
      { listingId: id, checkIn: day(from), checkOut: day(from + nights), guests: 1 },
      signed.token,
    );
    expect(quote.status).toBe(201);
    const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, signed.token);
    expect(booked.status).toBe(201);
    return booked.body.id;
  }

  beforeEach(async () => {
    app = await start();
    owner = await signIn('owner@example.com', ['host']);
    otherHost = await signIn('other-host@example.com', ['host']);
    manager = await signIn('manager@example.com', ['host']);
    viewer = await signIn('viewer@example.com', ['traveller']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    organisation = (await send('POST', '/organisations', { name: 'Coastal Stays' }, owner.token)).body.id;
    expect((await addMember(manager, 'manager')).status).toBe(201);
    expect((await addMember(viewer, 'viewer')).status).toBe(201);
  });

  afterEach(async () => {
    await app.stop();
  });

  describe('members', () => {
    it('lets the owner add an account by its email as a manager or a viewer, and shows the members in the organisation', async () => {
      const other = await signIn('third@example.com', ['traveller']);
      const added = await addMember(other, 'viewer');
      expect(added.status).toBe(201);
      expect(added.body).toEqual({ accountId: other.id, email: 'third@example.com', role: 'viewer' });

      const read = await readOrganisation(owner.token);
      expect(read.body.members).toEqual([
        { accountId: manager.id, email: manager.email, role: 'manager' },
        { accountId: viewer.id, email: viewer.email, role: 'viewer' },
        { accountId: other.id, email: other.email, role: 'viewer' },
      ]);
      expect((await send('GET', '/organisations/mine', undefined, owner.token)).body[0].members).toHaveLength(3);
    });

    it('changes the role of a member by adding it again, and keeps its place in the list', async () => {
      const changed = await addMember(manager, 'viewer');
      expect(changed.status).toBe(200);
      expect(changed.body).toEqual({ accountId: manager.id, email: manager.email, role: 'viewer' });
      expect((await readOrganisation(owner.token)).body.members.map((m: { accountId: string }) => m.accountId)).toEqual(
        [manager.id, viewer.id],
      );
    });

    it('finds the account by its email whatever its case, and not by the spaces around it', async () => {
      const other = await signIn('fourth@example.com', ['traveller']);
      const added = await send(
        'POST',
        `/organisations/${organisation}/members`,
        { email: '  FOURTH@Example.com ', role: 'manager' },
        owner.token,
      );
      expect(added.status).toBe(201);
      expect(added.body).toEqual({ accountId: other.id, email: 'fourth@example.com', role: 'manager' });
    });

    it('refuses a body that is not an object, or an email or role that is not a string, with 400', async () => {
      expect((await send('POST', `/organisations/${organisation}/members`, ['x'], owner.token)).status).toBe(400);
      expect((await send('POST', `/organisations/${organisation}/members`, undefined, owner.token)).status).toBe(400);
      expect((await addMember(traveller, 5 as unknown as string)).status).toBe(400);
      expect(
        (await send('POST', `/organisations/${organisation}/members`, { email: 5, role: 'viewer' }, owner.token))
          .status,
      ).toBe(400);
      expect(
        (await send('POST', `/organisations/${organisation}/members`, { email: traveller.email }, owner.token)).status,
      ).toBe(400);
    });

    it('refuses a blank email, a role that is neither manager nor viewer, and the owner itself, with 422', async () => {
      expect(
        (await send('POST', `/organisations/${organisation}/members`, { email: '  ', role: 'viewer' }, owner.token))
          .status,
      ).toBe(422);
      expect((await addMember(traveller, 'owner')).status).toBe(422);
      expect((await addMember(traveller, 'host')).status).toBe(422);
      expect((await addMember(owner, 'viewer')).status).toBe(422);
      expect((await readOrganisation(owner.token)).body.members).toHaveLength(2);
    });

    it('answers 404 for an email that is no account', async () => {
      const nobody = { id: '', email: 'nobody@example.com', token: '' };
      expect((await addMember(nobody, 'viewer')).status).toBe(404);
    });

    it('refuses a member or a viewer to add or remove members, with 403, and answers 404 to an account that is no member', async () => {
      const newcomer = await signIn('newcomer@example.com', ['traveller']);
      expect((await addMember(newcomer, 'viewer', manager.token)).status).toBe(403);
      expect((await addMember(newcomer, 'viewer', viewer.token)).status).toBe(403);
      expect(
        (await send('POST', `/organisations/${organisation}/members/${viewer.id}/remove`, undefined, manager.token))
          .status,
      ).toBe(403);
      expect(
        (await send('POST', `/organisations/${organisation}/members/${viewer.id}/remove`, undefined, viewer.token))
          .status,
      ).toBe(403);

      expect((await addMember(newcomer, 'viewer', traveller.token)).status).toBe(404);
      expect((await addMember(newcomer, 'viewer', otherHost.token)).status).toBe(404);
      expect(
        (await send('POST', `/organisations/${organisation}/members/${viewer.id}/remove`, undefined, traveller.token))
          .status,
      ).toBe(404);

      expect((await readOrganisation(owner.token)).body.members).toHaveLength(2);
    });

    it('lets the owner remove a member, which answers 204, and answers 404 for one that is not a member, the owner included', async () => {
      const removed = await send(
        'POST',
        `/organisations/${organisation}/members/${manager.id}/remove`,
        undefined,
        owner.token,
      );
      expect(removed.status).toBe(204);
      expect((await readOrganisation(owner.token)).body.members.map((m: { accountId: string }) => m.accountId)).toEqual(
        [viewer.id],
      );

      const again = await send(
        'POST',
        `/organisations/${organisation}/members/${manager.id}/remove`,
        undefined,
        owner.token,
      );
      expect(again.status).toBe(404);
      expect(
        (await send('POST', `/organisations/${organisation}/members/${owner.id}/remove`, undefined, owner.token))
          .status,
      ).toBe(404);
    });

    it('shows the organisation, with its members, to its owner and to its members, and to no one else', async () => {
      expect((await readOrganisation(owner.token)).status).toBe(200);
      expect((await readOrganisation(manager.token)).status).toBe(200);
      expect((await readOrganisation(manager.token)).body).toEqual(
        expect.objectContaining({ id: organisation, ownerId: owner.id, listingIds: [] }),
      );
      expect((await readOrganisation(viewer.token)).status).toBe(200);
      expect((await readOrganisation(traveller.token)).status).toBe(404);
      expect((await readOrganisation(otherHost.token)).status).toBe(404);
      expect((await readOrganisation()).status).toBe(401);
    });

    it('takes a removed member out of the organisation at once: it no longer sees it', async () => {
      await send('POST', `/organisations/${organisation}/members/${viewer.id}/remove`, undefined, owner.token);
      expect((await readOrganisation(viewer.token)).status).toBe(404);
    });
  });

  describe('what a viewer and a manager read', () => {
    it('lets a manager and a viewer read a draft of the organisation, its calendar and its prices, and hides it from anyone else', async () => {
      const draft = await listing();
      for (const signed of [manager, viewer]) {
        expect((await readListing(draft, signed.token)).status).toBe(200);
        expect(
          (await send('GET', `/listings/${draft}/calendar?from=${day(5)}&to=${day(7)}`, undefined, signed.token))
            .status,
        ).toBe(200);
        expect(
          (await send('GET', `/listings/${draft}/prices?from=${day(5)}&to=${day(7)}`, undefined, signed.token)).status,
        ).toBe(200);
      }
      expect((await readListing(draft, traveller.token)).status).toBe(404);
      expect((await readListing(draft, otherHost.token)).status).toBe(404);
      expect((await readListing(draft)).status).toBe(404);
    });

    it('lets a viewer read the bookings, the history and the contact of a stay, as a manager does', async () => {
      const published = await listing(owner, { published: true });
      const booking = await stay(published);

      for (const signed of [owner, manager, viewer]) {
        const read = await send('GET', `/bookings/${booking}`, undefined, signed.token);
        expect(read.status).toBe(200);
        expect(read.body.status).toBe('confirmed');
        expect(read.body.contact).toEqual({ email: traveller.email });
        expect((await send('GET', `/bookings/${booking}/history`, undefined, signed.token)).status).toBe(200);
        const listed = await send('GET', `/listings/${published}/bookings`, undefined, signed.token);
        expect(listed.status).toBe(200);
        expect(listed.body.map((b: { id: string }) => b.id)).toEqual([booking]);
      }
      expect((await send('GET', `/bookings/${booking}`, undefined, otherHost.token)).status).toBe(404);
      expect((await send('GET', `/listings/${published}/bookings`, undefined, otherHost.token)).status).toBe(403);
    });

    it('shows a request, a waiting one, to a viewer, but no contact until it is accepted', async () => {
      const published = await listing(owner, { published: true });
      await change(published, 'booking-mode', { mode: 'request' }, owner.token);
      const booking = await stay(published);

      const read = await send('GET', `/bookings/${booking}`, undefined, viewer.token);
      expect(read.status).toBe(200);
      expect(read.body.status).toBe('requested');
      expect(read.body.contact).toBeUndefined();
    });
  });

  describe('what a manager changes on the organisation listings', () => {
    it('lets a manager do on the listing what its host may: describe, publish, suspend and archive it', async () => {
      const draft = await listing();
      expect(
        (await send('PUT', `/listings/${draft}`, { ...description, title: 'Renamed' }, manager.token)).body.title,
      ).toBe('Renamed');
      expect((await send('POST', `/listings/${draft}/publish`, undefined, manager.token)).body.status).toBe(
        'published',
      );
      expect((await send('POST', `/listings/${draft}/suspend`, undefined, manager.token)).body.status).toBe(
        'suspended',
      );
      expect((await send('POST', `/listings/${draft}/publish`, undefined, manager.token)).body.status).toBe(
        'published',
      );
      expect((await send('POST', `/listings/${draft}/archive`, undefined, manager.token)).body.status).toBe('archived');
      expect((await change(draft, 'stay-limits', { minNights: 2, maxNights: 5 }, manager.token)).status).toBe(409);
    });

    it('lets a manager set the calendar, the prices, the rules, the window, the days and the discounts', async () => {
      const published = await listing(owner, { published: true });
      const outcomes = [
        await send('POST', `/listings/${published}/block`, { from: day(20), to: day(21) }, manager.token),
        await send('POST', `/listings/${published}/unblock`, { from: day(20), to: day(21) }, manager.token),
        await send(
          'POST',
          `/listings/${published}/seasonal-prices`,
          { from: day(30), to: day(31), nightlyPrice: 15000 },
          manager.token,
        ),
        await send(
          'POST',
          `/listings/${published}/seasonal-prices/clear`,
          { from: day(30), to: day(31) },
          manager.token,
        ),
        await change(published, 'stay-limits', { minNights: 2, maxNights: 5 }, manager.token),
        await change(published, 'tourist-tax', { perGuestPerNight: 200 }, manager.token),
        await change(published, 'booking-mode', { mode: 'request' }, manager.token),
        await change(published, 'amenities', { amenities: ['pool'] }, manager.token),
        await change(published, 'location', { latitude: 38.7, longitude: -9.1 }, manager.token),
        await change(published, 'discounts', { weeklyPercent: 5, monthlyPercent: 10 }, manager.token),
        await change(published, 'booking-window', { minNoticeDays: 1, maxAdvanceDays: 200 }, manager.token),
        await change(
          published,
          'arrival-days',
          { checkInDays: DAYS_OF_WEEK, checkOutDays: DAYS_OF_WEEK },
          manager.token,
        ),
        await change(
          published,
          'house-rules',
          { pets: true, smoking: false, events: false, checkInFrom: '16:00', checkOutBefore: '10:00' },
          manager.token,
        ),
      ];
      expect(outcomes.map(outcome => outcome.status)).toEqual([
        204, 204, 204, 204, 200, 200, 200, 200, 200, 200, 200, 200, 200,
      ]);

      const read = (await readListing(published, manager.token)).body;
      expect(read).toMatchObject({
        minNights: 2,
        maxNights: 5,
        touristTax: 200,
        bookingMode: 'request',
        amenities: ['pool'],
        houseRules: { pets: true, checkInFrom: '16:00' },
      });
    });

    it('answers a manager the same refusals a host gets: a stranger never sees a draft and a published listing is not theirs to change', async () => {
      const draft = await listing();
      expect((await send('POST', `/listings/${draft}/archive`, undefined, traveller.token)).status).toBe(404);
      const published = await listing(owner, { published: true });
      expect((await change(published, 'tourist-tax', { perGuestPerNight: 1 }, otherHost.token)).status).toBe(403);
      expect((await change(published, 'tourist-tax', { perGuestPerNight: 1 }, traveller.token)).status).toBe(403);
    });

    it('refuses a manager to change an archived listing, with 409', async () => {
      const draft = await listing();
      await send('POST', `/listings/${draft}/archive`, undefined, owner.token);
      expect((await change(draft, 'tourist-tax', { perGuestPerNight: 1 }, manager.token)).status).toBe(409);
    });
  });

  describe('what a viewer may not change', () => {
    it('refuses a viewer every change of a listing, with 403, and leaves the listing as it was', async () => {
      const published = await listing(owner, { published: true });
      const before = (await readListing(published, owner.token)).body;
      const refused = [
        await send('PUT', `/listings/${published}`, { ...description, title: 'Renamed' }, viewer.token),
        await send('POST', `/listings/${published}/suspend`, undefined, viewer.token),
        await send('POST', `/listings/${published}/block`, { from: day(20), to: day(21) }, viewer.token),
        await send(
          'POST',
          `/listings/${published}/seasonal-prices`,
          { from: day(30), to: day(31), nightlyPrice: 15000 },
          viewer.token,
        ),
        await change(published, 'tourist-tax', { perGuestPerNight: 1 }, viewer.token),
        await change(published, 'booking-mode', { mode: 'request' }, viewer.token),
        await change(published, 'discounts', { weeklyPercent: 5, monthlyPercent: 10 }, viewer.token),
      ];
      expect(refused.map(outcome => outcome.status)).toEqual([403, 403, 403, 403, 403, 403, 403]);
      expect((await readListing(published, owner.token)).body).toEqual(before);
    });

    it('refuses a viewer to change a draft it sees, with 403: a draft it may read is not one it may change', async () => {
      const draft = await listing();
      expect((await change(draft, 'tourist-tax', { perGuestPerNight: 1 }, viewer.token)).status).toBe(403);
      expect((await send('POST', `/listings/${draft}/publish`, undefined, viewer.token)).status).toBe(403);
    });
  });

  describe('bookings', () => {
    it('lets a manager accept a request and decline one, and records the manager as the one who decided', async () => {
      const requesting = await listing(owner, { published: true });
      await change(requesting, 'booking-mode', { mode: 'request' }, owner.token);
      const accepted = await stay(requesting, traveller, 10);
      const declined = await stay(requesting, traveller, 14);

      expect((await send('POST', `/bookings/${accepted}/accept`, undefined, manager.token)).body.status).toBe(
        'confirmed',
      );
      expect((await send('POST', `/bookings/${declined}/decline`, undefined, manager.token)).body.status).toBe(
        'declined',
      );
      const history = (await send('GET', `/bookings/${accepted}/history`, undefined, owner.token)).body;
      expect(history.at(-1)).toMatchObject({ status: 'confirmed', by: manager.id });
    });

    it('refuses a viewer to accept or decline a request, with 403, and the request stays as it was', async () => {
      const requesting = await listing(owner, { published: true });
      await change(requesting, 'booking-mode', { mode: 'request' }, owner.token);
      const booking = await stay(requesting);

      expect((await send('POST', `/bookings/${booking}/accept`, undefined, viewer.token)).status).toBe(403);
      expect((await send('POST', `/bookings/${booking}/decline`, undefined, viewer.token)).status).toBe(403);
      expect((await send('GET', `/bookings/${booking}`, undefined, owner.token)).body.status).toBe('requested');
    });

    it('lets a manager cancel a confirmed stay as the host, and a viewer cannot cancel it', async () => {
      const published = await listing(owner, { published: true });
      const booking = await stay(published);

      expect((await send('POST', `/bookings/${booking}/cancel`, undefined, viewer.token)).status).toBe(403);
      const cancelled = await send('POST', `/bookings/${booking}/cancel`, undefined, manager.token);
      expect(cancelled.status).toBe(200);
      expect(cancelled.body).toMatchObject({ status: 'cancelled', cancellation: { by: 'host' } });
    });

    it('lets the traveller cancel its own stay, as the traveller', async () => {
      const published = await listing(owner, { published: true });
      const booking = await stay(published);
      const cancelled = await send('POST', `/bookings/${booking}/cancel`, undefined, traveller.token);
      expect(cancelled.body.cancellation.by).toBe('traveller');
    });

    it('refuses a manager and a viewer to change the dates of a stay, which only its traveller may change', async () => {
      const published = await listing(owner, { published: true });
      const booking = await stay(published);
      const dates = { checkIn: day(20), checkOut: day(22) };

      expect((await send('POST', `/bookings/${booking}/change-dates`, dates, manager.token)).status).toBe(403);
      expect((await send('POST', `/bookings/${booking}/change-dates`, dates, viewer.token)).status).toBe(403);
      expect((await send('POST', `/bookings/${booking}/change-dates`, dates, traveller.token)).status).toBe(200);
    });

    it('refuses a manager to accept a request of a listing outside the organisation, which is not its own', async () => {
      const outside = await listing(owner, { published: true, inOrganisation: false });
      await change(outside, 'booking-mode', { mode: 'request' }, owner.token);
      const booking = await stay(outside);
      expect((await send('POST', `/bookings/${booking}/accept`, undefined, manager.token)).status).toBe(404);
    });

    it('takes a stay away from a member once it is removed, while the manager still sees it', async () => {
      const published = await listing(owner, { published: true });
      const booking = await stay(published);
      await send('POST', `/organisations/${organisation}/members/${viewer.id}/remove`, undefined, owner.token);
      expect((await send('GET', `/bookings/${booking}`, undefined, viewer.token)).status).toBe(404);
      expect((await send('GET', `/bookings/${booking}`, undefined, manager.token)).status).toBe(200);
    });
  });

  describe('a member books like any traveller', () => {
    it('lets a manager and a viewer quote and book a published listing of the organisation, but not its owner', async () => {
      const published = await listing(owner, { published: true });
      // `stay` asserts that the quote and the booking are both made (201).
      await stay(published, manager, 10);
      await stay(published, viewer, 14);

      const own = await send(
        'POST',
        '/quotes',
        { listingId: published, checkIn: day(20), checkOut: day(21), guests: 1 },
        owner.token,
      );
      expect(own.status).toBe(403);
    });

    it('does not let a member quote a draft of the organisation: a draft is no listing to a traveller', async () => {
      const draft = await listing();
      const quote = await send(
        'POST',
        '/quotes',
        { listingId: draft, checkIn: day(10), checkOut: day(11), guests: 1 },
        viewer.token,
      );
      expect(quote.status).toBe(404);
    });

    it('lets a member save a published listing of the organisation to its favourites, and a draft it sees is not saved (409)', async () => {
      const published = await listing(owner, { published: true });
      const draft = await listing();
      expect((await send('POST', `/listings/${published}/favourite`, undefined, viewer.token)).status).toBe(204);
      expect((await send('POST', `/listings/${draft}/favourite`, undefined, viewer.token)).status).toBe(409);
      expect((await send('POST', `/listings/${draft}/favourite`, undefined, traveller.token)).status).toBe(404);
    });
  });

  describe('the host routes stay the host', () => {
    it('lists nothing of the organisation to a manager on the host routes, and the owner lists it all', async () => {
      const published = await listing(owner, { published: true });
      await stay(published);
      const range = `from=${day(5)}&to=${day(30)}`;

      expect((await send('GET', `/hosts/me/bookings?${range}`, undefined, manager.token)).body).toEqual([]);
      expect((await send('GET', `/hosts/me/occupancy?${range}`, undefined, manager.token)).body).toEqual([]);
      expect((await send('GET', `/hosts/me/bookings?${range}`, undefined, owner.token)).body).toHaveLength(1);
      expect((await send('GET', `/hosts/me/occupancy?${range}`, undefined, owner.token)).body).toHaveLength(1);
    });

    it('refuses a manager to block nights of the organisation on the bulk route, and changes nothing', async () => {
      const published = await listing(owner, { published: true });
      const refused = await send(
        'POST',
        '/hosts/me/block',
        { listingIds: [published], from: day(20), to: day(21) },
        manager.token,
      );
      expect(refused.status).toBe(403);
      const calendar = await send(
        'GET',
        `/listings/${published}/calendar?from=${day(20)}&to=${day(21)}`,
        undefined,
        owner.token,
      );
      expect(calendar.body).toEqual([{ date: day(20), available: true }]);
    });

    it('lets a manager not move a listing into an organisation, and a listing stays where it is', async () => {
      const outside = await listing(owner, { published: true, inOrganisation: false });
      expect(
        (
          await send(
            'POST',
            `/listings/${outside}/move-to-organisation`,
            { organisationId: organisation },
            manager.token,
          )
        ).status,
      ).toBe(403);
      expect((await readListing(outside, traveller.token)).body.organisationId).toBeNull();
    });
  });

  describe('a listing outside the organisation, and another organisation', () => {
    it('gives a manager nothing over a listing of its host that is in no organisation', async () => {
      const loose = await listing(owner, { inOrganisation: false });
      const looseOnSale = await listing(owner, { published: true, inOrganisation: false });
      expect((await readListing(loose, manager.token)).status).toBe(404);
      expect((await readListing(looseOnSale, manager.token)).status).toBe(200);
      expect((await change(looseOnSale, 'tourist-tax', { perGuestPerNight: 1 }, manager.token)).status).toBe(403);
      expect((await change(loose, 'tourist-tax', { perGuestPerNight: 1 }, manager.token)).status).toBe(404);
    });

    it('gives a manager nothing over the listings of another organisation of the owner', async () => {
      const second = (await send('POST', '/organisations', { name: 'City Rooms' }, owner.token)).body.id;
      const elsewhere = (await send('POST', '/listings', { ...description, title: 'Elsewhere' }, owner.token)).body.id;
      await send('POST', `/listings/${elsewhere}/move-to-organisation`, { organisationId: second }, owner.token);
      await send('POST', `/listings/${elsewhere}/publish`, undefined, owner.token);
      expect((await readListing(elsewhere, manager.token)).status).toBe(200);
      expect((await change(elsewhere, 'tourist-tax', { perGuestPerNight: 1 }, manager.token)).status).toBe(403);
      expect((await send('POST', `/bookings/${await stay(elsewhere)}/accept`, undefined, manager.token)).status).toBe(
        404,
      );
    });

    it('does not show a manager of one organisation a listing in another, as a member or not', async () => {
      const second = (await send('POST', '/organisations', { name: 'City Rooms' }, owner.token)).body.id;
      const elsewhere = (await send('POST', '/listings', { ...description, title: 'Elsewhere' }, owner.token)).body.id;
      await send('POST', `/listings/${elsewhere}/move-to-organisation`, { organisationId: second }, owner.token);
      expect((await readListing(elsewhere, manager.token)).status).toBe(404);
    });
  });

  describe('the listings of an account', () => {
    it('lists, for a member, the listings of its organisations in every status, and for the owner its own too', async () => {
      const draft = await listing();
      const published = await listing(owner, { published: true });
      const own = await listing(manager, { inOrganisation: false });

      const forManager = (await send('GET', '/listings/mine', undefined, manager.token)).body.map(
        (l: { id: string }) => l.id,
      );
      expect(forManager).toEqual(expect.arrayContaining([draft, published, own]));
      expect(forManager).toHaveLength(3);

      const forViewer = await send('GET', '/listings/mine', undefined, viewer.token);
      expect(forViewer.status).toBe(200);
      expect(forViewer.body.map((l: { id: string }) => l.id)).toEqual(expect.arrayContaining([draft, published]));
      expect(forViewer.body.map((l: { id: string }) => l.id)).not.toContain(own);

      expect(
        (await send('GET', '/listings/mine', undefined, owner.token)).body.map((l: { id: string }) => l.id),
      ).toEqual(expect.arrayContaining([draft, published]));
    });

    it('still refuses a traveller that is no member with 403, and drops a removed member from the list at once', async () => {
      expect((await send('GET', '/listings/mine', undefined, traveller.token)).status).toBe(403);
      await listing();
      await send('POST', `/organisations/${organisation}/members/${viewer.id}/remove`, undefined, owner.token);
      expect((await send('GET', '/listings/mine', undefined, viewer.token)).status).toBe(403);
    });
  });

  describe('when a role changes', () => {
    it('takes a manager made viewer its changing rights away at once, and keeps its reading', async () => {
      const draft = await listing();
      expect((await change(draft, 'tourist-tax', { perGuestPerNight: 1 }, manager.token)).status).toBe(200);

      await addMember(manager, 'viewer');
      expect((await change(draft, 'tourist-tax', { perGuestPerNight: 2 }, manager.token)).status).toBe(403);
      expect((await readListing(draft, manager.token)).status).toBe(200);
    });

    it('takes a removed member every right at once, the reading included', async () => {
      const draft = await listing();
      await send('POST', `/organisations/${organisation}/members/${manager.id}/remove`, undefined, owner.token);
      expect((await readListing(draft, manager.token)).status).toBe(404);
      expect((await change(draft, 'tourist-tax', { perGuestPerNight: 2 }, manager.token)).status).toBe(404);
    });

    it('lets the owner keep everything it had over the organisation listings', async () => {
      const draft = await listing();
      expect((await change(draft, 'tourist-tax', { perGuestPerNight: 4 }, owner.token)).status).toBe(200);
      expect((await send('POST', `/listings/${draft}/publish`, undefined, owner.token)).status).toBe(200);
    });
  });
});

describe('the members of an organisation made before members', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'openstay-members-'));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('is none: the members table is created on opening, and the organisation keeps its owner', () => {
    const path = join(directory, 'openstay.db');
    const first = openDatabase(path);
    first.exec(`
      INSERT INTO accounts (id, email, password_hash, roles, created_at) VALUES ('owner', 'owner@example.com', 'x', '["host"]', '2026-01-01T00:00:00.000Z');
      INSERT INTO organisations (id, owner_id, name, created_at) VALUES ('org', 'owner', 'Coastal Stays', '2026-01-01T00:00:00.000Z');
      DROP TABLE organisation_members;
    `);
    first.close();

    const db = openDatabase(path);
    expect(
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'organisation_members'").get(),
    ).toEqual({
      name: 'organisation_members',
    });
    expect(new OrganisationStore(db).findVisible('org', 'owner')).toEqual({
      id: 'org',
      name: 'Coastal Stays',
      ownerId: 'owner',
      listingIds: [],
      members: [],
    });
    db.close();
  });
});
