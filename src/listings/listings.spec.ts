import { Application, createApplication } from '../app';
import { newTestDatabase, TestDatabase, withConnection } from '../test-database';

interface Reply {
  status: number;
  // The bodies are read loosely here: each test checks the shape it asserts on.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

/** The house rules of a listing nobody has declared them for. */
const UNDECLARED_HOUSE_RULES = {
  pets: false,
  smoking: false,
  events: false,
  checkInFrom: '15:00',
  checkOutBefore: '11:00',
};

/** The discounts of a listing no host has set them for. */
const UNDECLARED_DISCOUNTS = { weeklyPercent: 0, monthlyPercent: 0 };
const EVERY_DAY = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const UNDECLARED_ARRIVAL_DAYS = { checkInDays: EVERY_DAY, checkOutDays: EVERY_DAY };

describe('listings', () => {
  let testDatabase: TestDatabase;
  let app: Application | undefined;

  beforeEach(async () => {
    testDatabase = await newTestDatabase();
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    await testDatabase.drop();
  });

  async function start(): Promise<Application> {
    app = await createApplication({ databaseUrl: testDatabase.url });
    await app.start(0);
    return app;
  }

  async function request(
    method: string,
    path: string,
    { body, token, authorization }: { body?: unknown; token?: string; authorization?: string } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    if (authorization !== undefined) {
      headers.authorization = authorization;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  /** Signs up an account with these roles and returns a token for it. */
  async function accountWith(email: string, roles: string[]): Promise<string> {
    const signedUp = await request('POST', '/accounts', {
      body: { email, password: 'correct horse', roles },
    });
    expect(signedUp.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return signedIn.body.token as string;
  }

  // Each call signs up a new account, so a test may ask for as many as it needs.
  let accountCount = 0;
  const host = () => accountWith(`host${++accountCount}@example.com`, ['host']);
  const traveller = () => accountWith(`trav${++accountCount}@example.com`, ['traveller']);

  const create = (token: string, overrides: Record<string, unknown> = {}) =>
    request('POST', '/listings', { token, body: { ...DESCRIPTION, ...overrides } });

  /** Creates a listing for `token` and returns its id. */
  async function createdId(token: string, overrides: Record<string, unknown> = {}): Promise<string> {
    const reply = await create(token, overrides);
    expect(reply.status).toBe(201);
    return reply.body.id as string;
  }

  const read = (id: string, token?: string) => request('GET', `/listings/${id}`, { token });
  const statusOf = async (id: string, token: string) => (await read(id, token)).body.status;

  describe('creating a listing', () => {
    it('creates a draft for a host and answers its id', async () => {
      await start();
      const token = await host();
      const created = await create(token);
      expect(created.status).toBe(201);
      expect(Object.keys(created.body)).toEqual(['id']);

      const listing = await read(created.body.id, token);
      expect(listing).toEqual({
        status: 200,
        body: {
          id: created.body.id,
          hostId: expect.any(String),
          ...DESCRIPTION,
          status: 'draft',
          minNights: 1,
          maxNights: 365,
          touristTax: 0,
          organisationId: null,
          bookingMode: 'instant',
          amenities: [],
          houseRules: UNDECLARED_HOUSE_RULES,
          location: null,
          discounts: UNDECLARED_DISCOUNTS,
          lastMinute: null,
          extraGuests: null,
          bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
          arrivalDays: UNDECLARED_ARRIVAL_DAYS,
        },
      });
    });

    it('gives the listing its host as hostId', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      const me = await request('GET', '/accounts/me', { token });
      expect((await read(id, token)).body.hostId).toBe(me.body.id);
    });

    it('refuses a traveller, who is not a host, with 403', async () => {
      await start();
      expect((await create(await traveller())).status).toBe(403);
    });

    it('accepts an account that is both a traveller and a host', async () => {
      await start();
      const token = await accountWith('both@example.com', ['traveller', 'host']);
      expect((await create(token)).status).toBe(201);
    });

    it('refuses no sign-in with 401', async () => {
      await start();
      expect((await request('POST', '/listings', { body: DESCRIPTION })).status).toBe(401);
    });

    it('refuses a token that proves nothing with 401', async () => {
      await start();
      expect((await create('not-a-real-token')).status).toBe(401);
      expect((await request('POST', '/listings', { authorization: 'Basic abc', body: DESCRIPTION })).status).toBe(401);
    });

    it('keeps the title and city without their surrounding spaces', async () => {
      await start();
      const token = await host();
      const id = await createdId(token, { title: '  Harbour loft  ', city: ' Lisbon ' });
      expect((await read(id, token)).body).toMatchObject({ title: 'Harbour loft', city: 'Lisbon' });
    });

    it('accepts a title of exactly 100 characters, and a capacity of 1 or 16', async () => {
      await start();
      const token = await host();
      expect((await create(token, { title: 'x'.repeat(100) })).status).toBe(201);
      expect((await create(token, { capacity: 1 })).status).toBe(201);
      expect((await create(token, { capacity: 16 })).status).toBe(201);
    });

    it('accepts a nightly price of exactly 100 cents, and a cleaning fee of 0', async () => {
      await start();
      const token = await host();
      expect((await create(token, { nightlyPrice: 100, cleaningFee: 0 })).status).toBe(201);
    });

    it.each([
      ['an empty title', { title: '' }],
      ['a title of only spaces', { title: '   ' }],
      ['a title of 101 characters', { title: 'x'.repeat(101) }],
      ['a blank city', { city: '   ' }],
      ['a capacity of 0', { capacity: 0 }],
      ['a capacity of 17', { capacity: 17 }],
      ['a capacity that is not whole', { capacity: 2.5 }],
      ['a nightly price of 99 cents', { nightlyPrice: 99 }],
      ['a nightly price that is not whole cents', { nightlyPrice: 100.5 }],
      ['a negative cleaning fee', { cleaningFee: -1 }],
      ['a cleaning fee that is not whole cents', { cleaningFee: 0.5 }],
      ['a cancellation policy that does not exist', { cancellationPolicy: 'lenient' }],
    ])('refuses %s with 422', async (_case, overrides) => {
      await start();
      expect((await create(await host(), overrides)).status).toBe(422);
    });

    it.each([
      ['a missing title', { title: undefined }],
      ['a missing city', { city: undefined }],
      ['a missing capacity', { capacity: undefined }],
      ['a missing nightly price', { nightlyPrice: undefined }],
      ['a missing cleaning fee', { cleaningFee: undefined }],
      ['a missing cancellation policy', { cancellationPolicy: undefined }],
      ['a title that is not a string', { title: 42 }],
      ['a capacity that is not a number', { capacity: '4' }],
      ['a nightly price that is not a number', { nightlyPrice: '12000' }],
      ['a cancellation policy that is not a string', { cancellationPolicy: 1 }],
    ])('refuses %s with 400', async (_case, overrides) => {
      await start();
      expect((await create(await host(), overrides)).status).toBe(400);
    });

    it('refuses a body that is not an object with 400', async () => {
      await start();
      const token = await host();
      expect((await request('POST', '/listings', { token, body: ['Harbour loft'] })).status).toBe(400);
      expect((await request('POST', '/listings', { token })).status).toBe(400);
    });
  });

  describe('changing a listing', () => {
    it('replaces every field of the description, and keeps its status', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      const replaced = {
        title: 'Old town flat',
        city: 'Porto',
        capacity: 2,
        nightlyPrice: 9000,
        cleaningFee: 0,
        cancellationPolicy: 'strict',
      };
      const reply = await request('PUT', `/listings/${id}`, { token, body: replaced });
      expect(reply.status).toBe(200);
      expect(reply.body).toEqual({
        id,
        hostId: expect.any(String),
        ...replaced,
        status: 'draft',
        minNights: 1,
        maxNights: 365,
        touristTax: 0,
        organisationId: null,
        bookingMode: 'instant',
        amenities: [],
        houseRules: UNDECLARED_HOUSE_RULES,
        location: null,
        discounts: UNDECLARED_DISCOUNTS,
        lastMinute: null,
        extraGuests: null,
        bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
        arrivalDays: UNDECLARED_ARRIVAL_DAYS,
      });
      expect((await read(id, token)).body).toMatchObject(replaced);
    });

    it('can replace the description of a published and of a suspended listing', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      await request('POST', `/listings/${id}/publish`, { token });
      expect((await request('PUT', `/listings/${id}`, { token, body: { ...DESCRIPTION, city: 'Porto' } })).status).toBe(
        200,
      );
      await request('POST', `/listings/${id}/suspend`, { token });
      expect((await request('PUT', `/listings/${id}`, { token, body: { ...DESCRIPTION, city: 'Faro' } })).status).toBe(
        200,
      );
      expect((await read(id, token)).body).toMatchObject({ city: 'Faro', status: 'suspended' });
    });

    it('refuses a replacement that breaks a rule, and leaves the listing as it was', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      const reply = await request('PUT', `/listings/${id}`, { token, body: { ...DESCRIPTION, capacity: 17 } });
      expect(reply.status).toBe(422);
      expect((await read(id, token)).body).toMatchObject({ capacity: 4 });
    });

    it('refuses a replacement of an archived listing with 409', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      await request('POST', `/listings/${id}/archive`, { token });
      const reply = await request('PUT', `/listings/${id}`, { token, body: { ...DESCRIPTION, city: 'Porto' } });
      expect(reply.status).toBe(409);
      expect((await read(id, token)).body).toMatchObject({ city: 'Lisbon' });
    });

    it('refuses a change by a signed-out caller with 401', async () => {
      await start();
      const id = await createdId(await host());
      expect((await request('PUT', `/listings/${id}`, { body: DESCRIPTION })).status).toBe(401);
    });

    it('refuses a change of a published listing by another host with 403, and changes nothing', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      await request('POST', `/listings/${id}/publish`, { token });
      const other = await host();
      const reply = await request('PUT', `/listings/${id}`, { token: other, body: { ...DESCRIPTION, city: 'Porto' } });
      expect(reply.status).toBe(403);
      expect((await read(id)).body).toMatchObject({ city: 'Lisbon' });
    });

    it('answers 404 to a change of a draft by someone other than its host', async () => {
      await start();
      const id = await createdId(await host());
      const other = await accountWith('other@example.com', ['host']);
      expect((await request('PUT', `/listings/${id}`, { token: other, body: DESCRIPTION })).status).toBe(404);
    });

    it('answers 404 to a change of a listing that does not exist', async () => {
      await start();
      const token = await host();
      expect((await request('PUT', '/listings/no-such-listing', { token, body: DESCRIPTION })).status).toBe(404);
    });
  });

  describe('the life of a listing', () => {
    it('publishes a draft, and publishes a suspended listing again', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      expect((await request('POST', `/listings/${id}/publish`, { token })).body).toMatchObject({ status: 'published' });
      await request('POST', `/listings/${id}/suspend`, { token });
      expect((await request('POST', `/listings/${id}/publish`, { token })).body).toMatchObject({ status: 'published' });
    });

    it('suspends a published listing', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      await request('POST', `/listings/${id}/publish`, { token });
      const reply = await request('POST', `/listings/${id}/suspend`, { token });
      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({ id, status: 'suspended' });
    });

    it('archives a listing from draft, published and suspended', async () => {
      await start();
      const token = await host();
      const fromDraft = await createdId(token);
      const fromPublished = await createdId(token);
      const fromSuspended = await createdId(token);
      await request('POST', `/listings/${fromPublished}/publish`, { token });
      await request('POST', `/listings/${fromSuspended}/publish`, { token });
      await request('POST', `/listings/${fromSuspended}/suspend`, { token });

      for (const id of [fromDraft, fromPublished, fromSuspended]) {
        const reply = await request('POST', `/listings/${id}/archive`, { token });
        expect(reply.status).toBe(200);
        expect(reply.body).toMatchObject({ status: 'archived' });
      }
    });

    it.each([
      ['publish an archived listing', 'publish', 'archived'],
      ['publish a published listing', 'publish', 'published'],
      ['suspend a draft', 'suspend', 'draft'],
      ['suspend a suspended listing', 'suspend', 'suspended'],
      ['suspend an archived listing', 'suspend', 'archived'],
      ['archive an archived listing', 'archive', 'archived'],
    ])('refuses to %s with 409', async (_case, action, from) => {
      await start();
      const token = await host();
      const id = await createdId(token);
      if (from !== 'draft') {
        await request('POST', `/listings/${id}/publish`, { token });
      }
      if (from === 'suspended' || from === 'archived') {
        await request('POST', `/listings/${id}/suspend`, { token });
      }
      if (from === 'archived') {
        await request('POST', `/listings/${id}/archive`, { token });
      }
      const before = await statusOf(id, token);
      expect(before).toBe(from);
      expect((await request('POST', `/listings/${id}/${action}`, { token })).status).toBe(409);
      expect(await statusOf(id, token)).toBe(from);
    });

    it('refuses a state change by a signed-out caller with 401', async () => {
      await start();
      const id = await createdId(await host());
      expect((await request('POST', `/listings/${id}/publish`)).status).toBe(401);
    });

    it('refuses a state change by another host to a published listing with 403', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      await request('POST', `/listings/${id}/publish`, { token });
      const other = await host();
      expect((await request('POST', `/listings/${id}/suspend`, { token: other })).status).toBe(403);
      expect((await request('POST', `/listings/${id}/archive`, { token: other })).status).toBe(403);
      expect((await read(id)).body.status).toBe('published');
    });

    it('answers 404 to a state change by someone other than the host of a draft', async () => {
      await start();
      const id = await createdId(await host());
      const other = await accountWith('other@example.com', ['host']);
      expect((await request('POST', `/listings/${id}/publish`, { token: other })).status).toBe(404);
      expect((await request('POST', `/listings/no-such-listing/publish`, { token: other })).status).toBe(404);
    });
  });

  describe('who sees a listing', () => {
    it('shows a published listing to anyone, signed in or not', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      await request('POST', `/listings/${id}/publish`, { token });

      expect((await read(id)).status).toBe(200);
      expect((await read(id, await traveller())).status).toBe(200);
      expect((await read(id, await accountWith('other@example.com', ['host']))).status).toBe(200);
    });

    it.each([
      ['a draft', []],
      ['a suspended listing', ['publish', 'suspend']],
      ['an archived listing', ['archive']],
    ])('hides %s from anyone but its host, who still sees it', async (_case, steps) => {
      await start();
      const token = await host();
      const id = await createdId(token);
      for (const step of steps) {
        await request('POST', `/listings/${id}/${step}`, { token });
      }

      expect((await read(id)).status).toBe(404);
      expect((await read(id, await traveller())).status).toBe(404);
      expect((await read(id, await accountWith('other@example.com', ['host']))).status).toBe(404);
      expect((await read(id, token)).status).toBe(200);
    });

    it('answers 404 for a listing that does not exist', async () => {
      await start();
      expect((await read('no-such-listing')).status).toBe(404);
    });

    it('refuses a token that proves nothing, even for a published listing, with 401', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      await request('POST', `/listings/${id}/publish`, { token });
      expect((await read(id, 'not-a-real-token')).status).toBe(401);
    });
  });

  describe('the listings of a host', () => {
    it('lists the host’s own listings in every state, the most recently created first', async () => {
      await start();
      const token = await host();
      const first = await createdId(token, { title: 'First' });
      const second = await createdId(token, { title: 'Second' });
      const third = await createdId(token, { title: 'Third' });
      await request('POST', `/listings/${second}/publish`, { token });
      await request('POST', `/listings/${third}/publish`, { token });
      await request('POST', `/listings/${third}/archive`, { token });

      const mine = await request('GET', '/listings/mine', { token });
      expect(mine.status).toBe(200);
      expect(mine.body.map((listing: { id: string }) => listing.id)).toEqual([third, second, first]);
      expect(mine.body.map((listing: { status: string }) => listing.status)).toEqual([
        'archived',
        'published',
        'draft',
      ]);
      expect(mine.body[0]).toEqual({
        id: third,
        hostId: expect.any(String),
        ...DESCRIPTION,
        title: 'Third',
        status: 'archived',
        minNights: 1,
        maxNights: 365,
        touristTax: 0,
        organisationId: null,
        bookingMode: 'instant',
        amenities: [],
        houseRules: UNDECLARED_HOUSE_RULES,
        location: null,
        discounts: UNDECLARED_DISCOUNTS,
        lastMinute: null,
        extraGuests: null,
        bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
        arrivalDays: UNDECLARED_ARRIVAL_DAYS,
      });
    });

    it('does not list the listings of another host', async () => {
      await start();
      await createdId(await host());
      const other = await accountWith('other@example.com', ['host']);
      expect((await request('GET', '/listings/mine', { token: other })).body).toEqual([]);
    });

    it('refuses a traveller, who has no listings, with 403', async () => {
      await start();
      expect((await request('GET', '/listings/mine', { token: await traveller() })).status).toBe(403);
    });

    it('refuses a signed-out caller with 401', async () => {
      await start();
      expect((await request('GET', '/listings/mine')).status).toBe(401);
    });
  });

  describe('searching', () => {
    const search = (query: string, token?: string) => request('GET', `/listings${query}`, { token });
    const idsOf = (reply: Reply): string[] => reply.body.map((listing: { id: string }) => listing.id);

    /** Creates a listing for `token` and publishes it. */
    async function publishedId(token: string, overrides: Record<string, unknown> = {}): Promise<string> {
      const id = await createdId(token, overrides);
      expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
      return id;
    }

    /** Lets the clock move on, so that two publications are dated apart. */
    const later = () => new Promise(resolve => setTimeout(resolve, 5));

    it('finds a published listing in the city as a listing, with the fields a traveller needs', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token, { title: 'Harbour loft' });
      const reply = await search('?city=Lisbon');
      expect(reply.status).toBe(200);
      expect(reply.body).toEqual([
        {
          id,
          hostId: expect.any(String),
          ...DESCRIPTION,
          title: 'Harbour loft',
          status: 'published',
          minNights: 1,
          maxNights: 365,
          touristTax: 0,
          organisationId: null,
          bookingMode: 'instant',
          amenities: [],
          houseRules: UNDECLARED_HOUSE_RULES,
          location: null,
          discounts: UNDECLARED_DISCOUNTS,
          lastMinute: null,
          extraGuests: null,
          bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
          arrivalDays: UNDECLARED_ARRIVAL_DAYS,
        },
      ]);
      expect(Object.keys(reply.body[0]).sort()).toEqual(
        [
          'cancellationPolicy',
          'bookingMode',
          'capacity',
          'city',
          'cleaningFee',
          'hostId',
          'houseRules',
          'id',
          'amenities',
          'maxNights',
          'minNights',
          'nightlyPrice',
          'status',
          'title',
          'touristTax',
          'location',
          'discounts',
          'extraGuests',
          'lastMinute',
          'bookingWindow',
          'arrivalDays',
          'organisationId',
        ].sort(),
      );
    });

    it('anyone may search: signed out, signed in as a traveller, or as the host', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      expect(idsOf(await search('?city=Lisbon'))).toEqual([id]);
      expect(idsOf(await search('?city=Lisbon', await traveller()))).toEqual([id]);
      expect(idsOf(await search('?city=Lisbon', token))).toEqual([id]);
      // A token that proves nothing is not a reason to refuse an anonymous search.
      expect((await search('?city=Lisbon', 'not-a-real-token')).status).toBe(200);
    });

    it('never finds a draft, a suspended or an archived listing', async () => {
      await start();
      const token = await host();
      await createdId(token, { city: 'Lisbon' });
      const suspended = await publishedId(token);
      await request('POST', `/listings/${suspended}/suspend`, { token });
      const archived = await publishedId(token);
      await request('POST', `/listings/${archived}/archive`, { token });
      const live = await publishedId(token);

      expect(idsOf(await search('?city=Lisbon'))).toEqual([live]);
    });

    it('finds only the listings in the city asked for', async () => {
      await start();
      const token = await host();
      const lisbon = await publishedId(token, { city: 'Lisbon' });
      await publishedId(token, { city: 'Porto' });
      expect(idsOf(await search('?city=Lisbon'))).toEqual([lisbon]);
      expect(idsOf(await search('?city=Lisb'))).toEqual([]);
    });

    it('matches the city whatever its case, and without the spaces around it', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token, { city: 'Évora' });
      for (const city of ['Évora', 'évora', 'ÉVORA', '  évora  ']) {
        expect(idsOf(await search(`?city=${encodeURIComponent(city)}`))).toEqual([id]);
      }
    });

    it('finds a listing that takes at least the guests asked for, and one guest when none are asked for', async () => {
      await start();
      const token = await host();
      const small = await publishedId(token, { capacity: 2 });
      const large = await publishedId(token, { capacity: 4 });

      expect(new Set(idsOf(await search('?city=Lisbon')))).toEqual(new Set([small, large]));
      expect(new Set(idsOf(await search('?city=Lisbon&guests=1')))).toEqual(new Set([small, large]));
      expect(idsOf(await search('?city=Lisbon&guests=3'))).toEqual([large]);
      // A capacity of exactly the guests counts.
      expect(idsOf(await search('?city=Lisbon&guests=4'))).toEqual([large]);
      expect(idsOf(await search('?city=Lisbon&guests=5'))).toEqual([]);
    });

    it('lists the cheapest nightly price first, whatever the order they were published in', async () => {
      await start();
      const token = await host();
      const dear = await publishedId(token, { nightlyPrice: 15000 });
      await later();
      const cheap = await publishedId(token, { nightlyPrice: 9000 });
      expect(idsOf(await search('?city=Lisbon'))).toEqual([cheap, dear]);
    });

    it('lists, at the same price, the listing published first, whatever the order they were created in', async () => {
      await start();
      const token = await host();
      const created = await createdId(token);
      const publishedFirst = await createdId(token);
      expect((await request('POST', `/listings/${publishedFirst}/publish`, { token })).status).toBe(200);
      await later();
      expect((await request('POST', `/listings/${created}/publish`, { token })).status).toBe(200);
      expect(idsOf(await search('?city=Lisbon'))).toEqual([publishedFirst, created]);
    });

    it('dates a listing from the latest time it was published', async () => {
      await start();
      const token = await host();
      const first = await publishedId(token);
      await later();
      const second = await publishedId(token);
      await later();
      await request('POST', `/listings/${first}/suspend`, { token });
      await request('POST', `/listings/${first}/publish`, { token });
      expect(idsOf(await search('?city=Lisbon'))).toEqual([second, first]);
    });

    it('lists listings published at the same moment by id', async () => {
      await start();
      const token = await host();
      const a = await publishedId(token);
      const b = await publishedId(token);
      // Two publications in the same millisecond are only reproduced by writing the dates directly.
      await withConnection(testDatabase.url, database =>
        database.run('UPDATE listings SET published_at = ? WHERE id IN (?, ?)', ['2027-01-01T00:00:00.000Z', a, b]),
      );
      expect(idsOf(await search('?city=Lisbon'))).toEqual([a, b].sort());
    });

    it('finds the listings open for the whole stay asked for', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      expect(idsOf(await search('?city=Lisbon&checkIn=2027-03-01&checkOut=2027-03-05&guests=2'))).toEqual([id]);
    });

    it('accepts a stay of exactly one night, and a leap day', async () => {
      await start();
      const token = await host();
      await publishedId(token);
      expect((await search('?city=Lisbon&checkIn=2027-03-01&checkOut=2027-03-02')).status).toBe(200);
      expect((await search('?city=Lisbon&checkIn=2028-02-28&checkOut=2028-02-29')).status).toBe(200);
    });

    it('refuses a search with no city, or a blank one, with 400', async () => {
      await start();
      expect((await search('')).status).toBe(400);
      expect((await search('?guests=2')).status).toBe(400);
      expect((await search('?city=')).status).toBe(400);
      expect((await search('?city=%20%20')).status).toBe(400);
    });

    it('refuses a city given twice with 400', async () => {
      await start();
      expect((await search('?city=Lisbon&city=Porto')).status).toBe(400);
    });

    it('refuses a check-in without a check-out, or a check-out without a check-in, with 400', async () => {
      await start();
      expect((await search('?city=Lisbon&checkIn=2027-03-01')).status).toBe(400);
      expect((await search('?city=Lisbon&checkOut=2027-03-05')).status).toBe(400);
    });

    it('refuses a check-out on or before the check-in, which is not one night, with 400', async () => {
      await start();
      expect((await search('?city=Lisbon&checkIn=2027-03-01&checkOut=2027-03-01')).status).toBe(400);
      expect((await search('?city=Lisbon&checkIn=2027-03-05&checkOut=2027-03-01')).status).toBe(400);
    });

    it('refuses a date that is not a real YYYY-MM-DD date with 400', async () => {
      await start();
      for (const date of ['2027-02-29', '2027-13-01', '2027-03-32', '2027/03/01', '2027-3-1', 'tomorrow', '']) {
        expect((await search(`?city=Lisbon&checkIn=${date}&checkOut=2027-03-05`)).status).toBe(400);
        expect((await search(`?city=Lisbon&checkIn=2027-03-01&checkOut=${date}`)).status).toBe(400);
      }
    });

    it('refuses fewer than one guest, and a guest count that is not a whole number, with 400', async () => {
      await start();
      for (const guests of ['0', '-1', 'two', '1.5', '', '1e2']) {
        expect((await search(`?city=Lisbon&guests=${guests}`)).status).toBe(400);
      }
      expect((await search('?city=Lisbon&guests=1&guests=2')).status).toBe(400);
    });
  });

  describe('the tourist tax', () => {
    const setTax = (id: string, token: string | undefined, body: unknown) =>
      request('PUT', `/listings/${id}/tourist-tax`, { token, body });

    it('is 0 until the host declares one', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      expect((await read(id, token)).body.touristTax).toBe(0);
    });

    it('is declared by the host per guest and per night, in cents, and the listing shows it', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      const declared = await setTax(id, token, { perGuestPerNight: 350 });
      expect(declared.status).toBe(200);
      expect(declared.body).toMatchObject({ id, touristTax: 350 });
      expect((await read(id, token)).body.touristTax).toBe(350);
    });

    it('can be declared again, including as 0', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      await setTax(id, token, { perGuestPerNight: 350 });
      expect((await setTax(id, token, { perGuestPerNight: 0 })).body.touristTax).toBe(0);
      expect((await read(id, token)).body.touristTax).toBe(0);
    });

    it('is kept when the host changes the description of the listing', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      await setTax(id, token, { perGuestPerNight: 200 });
      await request('PUT', `/listings/${id}`, { token, body: { ...DESCRIPTION, title: 'Renamed' } });
      expect((await read(id, token)).body).toMatchObject({ title: 'Renamed', touristTax: 200 });
    });

    it('refuses a body with no value, or one that is not a number, with 400', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      for (const body of [{}, { perGuestPerNight: '300' }, { perGuestPerNight: null }, ['300']]) {
        expect((await setTax(id, token, body)).status).toBe(400);
      }
    });

    it('refuses a value that is negative or not a whole number of cents, with 422', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      for (const perGuestPerNight of [-1, 2.5]) {
        expect((await setTax(id, token, { perGuestPerNight })).status).toBe(422);
      }
      expect((await read(id, token)).body.touristTax).toBe(0);
    });

    it('is changed only by the host of the listing: a traveller or another host is 403, no sign-in is 401', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      // Published, so that others can see the listing and are refused for not being its host, not hidden from it.
      await request('POST', `/listings/${id}/publish`, { token });
      expect((await setTax(id, await traveller(), { perGuestPerNight: 100 })).status).toBe(403);
      expect((await setTax(id, await host(), { perGuestPerNight: 100 })).status).toBe(403);
      expect((await setTax(id, undefined, { perGuestPerNight: 100 })).status).toBe(401);
      expect((await read(id, token)).body.touristTax).toBe(0);
    });

    it('answers 404 for a listing that does not exist, or that another host cannot see', async () => {
      await start();
      const token = await host();
      const draft = await createdId(token);
      expect((await setTax('no-such-listing', token, { perGuestPerNight: 100 })).status).toBe(404);
      expect((await setTax(draft, await host(), { perGuestPerNight: 100 })).status).toBe(404);
    });

    it('is not changed once the listing is archived: 409, and the tax stays as it was', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      await setTax(id, token, { perGuestPerNight: 150 });
      await request('POST', `/listings/${id}/archive`, { token });
      expect((await setTax(id, token, { perGuestPerNight: 900 })).status).toBe(409);
      expect((await read(id, token)).body.touristTax).toBe(150);
    });
  });

  describe('keeping what it is given', () => {
    it('keeps listings and their states after a restart on the same file', async () => {
      await start();
      const token = await host();
      const draft = await createdId(token, { title: 'Still a draft' });
      const published = await createdId(token, { title: 'Live' });
      await request('POST', `/listings/${published}/publish`, { token });
      await app!.stop();
      app = undefined;

      await start();
      expect((await read(draft, token)).body).toMatchObject({ title: 'Still a draft', status: 'draft' });
      expect((await read(published)).body).toMatchObject({ title: 'Live', status: 'published' });
      expect((await request('GET', '/listings/mine', { token })).body).toHaveLength(2);
    });
  });
});
