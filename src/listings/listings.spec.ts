import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application, createApplication } from '../app';

interface Reply {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
  body: any;
}

interface Signed {
  id: string;
  token: string;
}

type Action = 'publish' | 'suspend' | 'archive';

const PASSWORD = 'correct horse';
const description = {
  title: 'Sunny loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

describe('listings', () => {
  let app: Application;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;

  async function start(databasePath: string): Promise<Application> {
    const started = await createApplication({ databasePath });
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
    const created = await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    return { id: created.body.id, token: login.body.token };
  }

  const create = (body: unknown, signed: Signed = host) => send('POST', '/listings', body, signed.token);
  const read = (id: string, token?: string) => send('GET', `/listings/${id}`, undefined, token);
  const replace = (id: string, body: unknown, signed: Signed = host) =>
    send('PUT', `/listings/${id}`, body, signed.token);
  const act = (id: string, action: Action, signed: Signed = host) =>
    send('POST', `/listings/${id}/${action}`, undefined, signed.token);

  /** A host's listing, created with `description` and then moved to `status` by the lifecycle. */
  async function listingIn(status: 'draft' | 'published' | 'suspended' | 'archived', signed = host): Promise<string> {
    const id = (await create({ ...description, title: `${status} place` }, signed)).body.id;
    if (status === 'published') await act(id, 'publish', signed);
    if (status === 'suspended') {
      await act(id, 'publish', signed);
      await act(id, 'suspend', signed);
    }
    if (status === 'archived') await act(id, 'archive', signed);
    return id;
  }

  beforeEach(async () => {
    app = await start(':memory:');
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  describe('creating a listing', () => {
    it('creates a draft and answers its id, with every field as the host gave it', async () => {
      const created = await create(description);
      expect(created.status).toBe(201);
      expect(created.body).toEqual({ id: expect.any(String) });

      expect(await read(created.body.id, host.token)).toEqual({
        status: 200,
        body: {
          id: created.body.id,
          hostId: host.id,
          ...description,
          status: 'draft',
          minNights: 1,
          maxNights: 365,
          touristTax: 0,
          bookingMode: 'instant',
          amenities: [],
          houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
          discounts: { weeklyPercent: 0, monthlyPercent: 0 },
          bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
          arrivalDays: {
            checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
            checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
          },
          location: null,
          organisationId: null,
        },
      });
    });

    it('stores the title and city without the spaces around them', async () => {
      const created = await create({ ...description, title: '  Sunny loft  ', city: ' Lisbon ' });
      const listing = (await read(created.body.id, host.token)).body;
      expect(listing.title).toBe('Sunny loft');
      expect(listing.city).toBe('Lisbon');
    });

    it('accepts a title from 1 to 100 characters and refuses a blank one or one longer', async () => {
      expect((await create({ ...description, title: 'x' })).status).toBe(201);
      expect((await create({ ...description, title: 'x'.repeat(100) })).status).toBe(201);
      expect((await create({ ...description, title: 'x'.repeat(101) })).status).toBe(422);
      expect((await create({ ...description, title: '' })).status).toBe(422);
      expect((await create({ ...description, title: '   ' })).status).toBe(422);
    });

    it('refuses a blank city', async () => {
      expect((await create({ ...description, city: '' })).status).toBe(422);
      expect((await create({ ...description, city: '  ' })).status).toBe(422);
    });

    it('accepts a capacity from 1 to 16 and refuses others', async () => {
      expect((await create({ ...description, capacity: 1 })).status).toBe(201);
      expect((await create({ ...description, capacity: 16 })).status).toBe(201);
      expect((await create({ ...description, capacity: 0 })).status).toBe(422);
      expect((await create({ ...description, capacity: 17 })).status).toBe(422);
      expect((await create({ ...description, capacity: 2.5 })).status).toBe(422);
    });

    it('accepts a nightly price of at least 100 cents and refuses less or a fraction of a cent', async () => {
      expect((await create({ ...description, nightlyPrice: 100 })).status).toBe(201);
      expect((await create({ ...description, nightlyPrice: 99 })).status).toBe(422);
      expect((await create({ ...description, nightlyPrice: 100.5 })).status).toBe(422);
    });

    it('accepts a cleaning fee of 0 or more and refuses a negative or a fraction of a cent', async () => {
      expect((await create({ ...description, cleaningFee: 0 })).status).toBe(201);
      expect((await create({ ...description, cleaningFee: -1 })).status).toBe(422);
      expect((await create({ ...description, cleaningFee: 0.5 })).status).toBe(422);
    });

    it('accepts the three cancellation policies and refuses any other', async () => {
      for (const cancellationPolicy of ['flexible', 'moderate', 'strict']) {
        expect((await create({ ...description, cancellationPolicy })).status).toBe(201);
      }
      expect((await create({ ...description, cancellationPolicy: 'lenient' })).status).toBe(422);
      expect((await create({ ...description, cancellationPolicy: 'Flexible' })).status).toBe(422);
    });

    it('refuses a body missing a field, or a field of the wrong type, with 400', async () => {
      for (const field of Object.keys(description)) {
        const withoutField = Object.fromEntries(Object.entries(description).filter(([key]) => key !== field));
        expect((await create(withoutField)).status).toBe(400);
      }
      expect((await create({ ...description, nightlyPrice: '12000' })).status).toBe(400);
      expect((await create({ ...description, title: 42 })).status).toBe(400);
      expect((await create(['not', 'an', 'object'])).status).toBe(400);
    });

    it('refuses an account that is not a host with 403, and a missing or made-up token with 401', async () => {
      expect((await create(description, traveller)).status).toBe(403);
      expect((await send('POST', '/listings', description)).status).toBe(401);
      expect((await send('POST', '/listings', description, 'made-up-token')).status).toBe(401);
    });
  });

  describe('changing a listing', () => {
    it('replaces every field of the description and keeps the host and the status', async () => {
      const id = await listingIn('draft');
      const replaced = {
        title: 'Quiet studio',
        city: 'Porto',
        capacity: 1,
        nightlyPrice: 8000,
        cleaningFee: 0,
        cancellationPolicy: 'strict',
      };
      const reply = await replace(id, replaced);
      expect(reply.status).toBe(200);
      expect(await read(id, host.token)).toEqual({
        status: 200,
        body: {
          id,
          hostId: host.id,
          ...replaced,
          status: 'draft',
          minNights: 1,
          maxNights: 365,
          touristTax: 0,
          bookingMode: 'instant',
          amenities: [],
          houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
          discounts: { weeklyPercent: 0, monthlyPercent: 0 },
          bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
          arrivalDays: {
            checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
            checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
          },
          location: null,
          organisationId: null,
        },
      });
    });

    it('replaces the description in every state but archived', async () => {
      for (const status of ['draft', 'published', 'suspended'] as const) {
        const id = await listingIn(status);
        expect((await replace(id, { ...description, title: `changed ${status}` })).status).toBe(200);
        const listing = (await read(id, host.token)).body;
        expect(listing.title).toBe(`changed ${status}`);
        expect(listing.status).toBe(status);
      }
    });

    it('refuses to change an archived listing with 409, and leaves it as it was', async () => {
      const id = await listingIn('archived');
      expect((await replace(id, { ...description, title: 'too late' })).status).toBe(409);
      expect((await read(id, host.token)).body.title).toBe('archived place');
    });

    it('refuses an invalid description with 422 and changes nothing', async () => {
      const id = await listingIn('draft');
      expect((await replace(id, { ...description, capacity: 17 })).status).toBe(422);
      expect((await read(id, host.token)).body.capacity).toBe(description.capacity);
    });

    it('lets only the host change it: another host sees a draft as absent, and a published one as not theirs', async () => {
      const draft = await listingIn('draft');
      const published = await listingIn('published');
      expect((await replace(draft, description, otherHost)).status).toBe(404);
      expect((await replace(published, description, otherHost)).status).toBe(403);
      expect((await replace(published, description, traveller)).status).toBe(403);
    });

    it('refuses a change with no token with 401', async () => {
      const id = await listingIn('published');
      expect((await send('PUT', `/listings/${id}`, description)).status).toBe(401);
    });

    it('answers 404 for a listing that does not exist', async () => {
      expect((await replace('no-such-listing', description)).status).toBe(404);
    });
  });

  describe('publishing, suspending and archiving', () => {
    it('publishes a draft, suspends a published one, and publishes a suspended one again', async () => {
      const id = await listingIn('draft');
      expect((await act(id, 'publish')).body.status).toBe('published');
      expect((await act(id, 'suspend')).body.status).toBe('suspended');
      expect((await act(id, 'publish')).body.status).toBe('published');
    });

    it('archives a listing from draft, published or suspended', async () => {
      for (const status of ['draft', 'published', 'suspended'] as const) {
        const id = await listingIn(status);
        expect((await act(id, 'archive')).body.status).toBe('archived');
      }
    });

    it('refuses publishing a published listing, suspending a draft or suspended one, with 409', async () => {
      const published = await listingIn('published');
      expect((await act(published, 'publish')).status).toBe(409);
      expect((await act(await listingIn('draft'), 'suspend')).status).toBe(409);
      expect((await act(await listingIn('suspended'), 'suspend')).status).toBe(409);
    });

    it('refuses every action on an archived listing with 409, and leaves it archived', async () => {
      const id = await listingIn('archived');
      for (const action of ['publish', 'suspend', 'archive'] as const) {
        expect((await act(id, action)).status).toBe(409);
      }
      expect((await read(id, host.token)).body.status).toBe('archived');
    });

    it('lets only the host change its status: another host and a traveller get 404 or 403, nobody gets through unsigned', async () => {
      const draft = await listingIn('draft');
      const published = await listingIn('published');
      expect((await act(draft, 'publish', otherHost)).status).toBe(404);
      expect((await act(published, 'suspend', otherHost)).status).toBe(403);
      expect((await act(published, 'archive', traveller)).status).toBe(403);
      expect((await send('POST', `/listings/${published}/suspend`)).status).toBe(401);
      expect((await act('no-such-listing', 'publish')).status).toBe(404);
      expect((await read(published)).body.status).toBe('published');
    });
  });

  describe('who sees a listing', () => {
    it('shows a published listing to anyone, signed in or not', async () => {
      const id = await listingIn('published');
      expect((await read(id)).status).toBe(200);
      expect((await read(id, traveller.token)).status).toBe(200);
      expect((await read(id, otherHost.token)).status).toBe(200);
    });

    it('shows a draft, suspended or archived listing to its host only, and to nobody else as nonexistent', async () => {
      for (const status of ['draft', 'suspended', 'archived'] as const) {
        const id = await listingIn(status);
        expect((await read(id)).status).toBe(404);
        expect((await read(id, traveller.token)).status).toBe(404);
        expect((await read(id, otherHost.token)).status).toBe(404);
        expect((await read(id, host.token)).status).toBe(200);
      }
    });

    it('answers 404 for a listing that does not exist, and 401 for a token that is not an account', async () => {
      expect((await read('no-such-listing', host.token)).status).toBe(404);
      expect((await read(await listingIn('published'), 'made-up-token')).status).toBe(401);
    });
  });

  describe("a host's listings", () => {
    it("lists the host's own listings in every state, the most recently created first", async () => {
      const draft = await listingIn('draft');
      const published = await listingIn('published');
      const archived = await listingIn('archived');
      await listingIn('published', otherHost);

      const reply = await send('GET', '/listings/mine', undefined, host.token);
      expect(reply.status).toBe(200);
      expect(reply.body.map((listing: { id: string }) => listing.id)).toEqual([archived, published, draft]);
      expect(reply.body.map((listing: { status: string }) => listing.status)).toEqual([
        'archived',
        'published',
        'draft',
      ]);
      expect(reply.body[0]).toEqual({
        id: archived,
        hostId: host.id,
        ...{ ...description, title: 'archived place' },
        status: 'archived',
        minNights: 1,
        maxNights: 365,
        touristTax: 0,
        bookingMode: 'instant',
        amenities: [],
        houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
        discounts: { weeklyPercent: 0, monthlyPercent: 0 },
        bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
        arrivalDays: {
          checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
          checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
        },
        location: null,
        organisationId: null,
      });
    });

    it('answers an empty list to a host with no listings', async () => {
      expect(await send('GET', '/listings/mine', undefined, host.token)).toEqual({ status: 200, body: [] });
    });

    it('refuses a traveller with 403, and a request with no token with 401', async () => {
      expect((await send('GET', '/listings/mine', undefined, traveller.token)).status).toBe(403);
      expect((await send('GET', '/listings/mine')).status).toBe(401);
    });
  });

  describe('keeping listings', () => {
    let dir: string;

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'openstay-'));
    });

    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    it('keeps listings, their statuses and their hosts across a restart on the same file', async () => {
      const databasePath = join(dir, 'openstay.db');
      await app.stop();

      app = await start(databasePath);
      const host2 = await signIn('ada@example.com', ['host']);
      const id = (await create(description, host2)).body.id;
      await act(id, 'publish', host2);
      await app.stop();

      app = await start(databasePath);
      expect((await read(id)).body).toEqual({
        id,
        hostId: host2.id,
        ...description,
        status: 'published',
        minNights: 1,
        maxNights: 365,
        touristTax: 0,
        bookingMode: 'instant',
        amenities: [],
        houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
        discounts: { weeklyPercent: 0, monthlyPercent: 0 },
        bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
        arrivalDays: {
          checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
          checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
        },
        location: null,
        organisationId: null,
      });
    });
  });
});
