import { startTestApplication, TestClient } from '../testing';

const description = {
  title: 'Flat by the canal',
  city: 'Amsterdam',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 3000,
  cancellationPolicy: 'moderate',
};

describe('listings', () => {
  let client: TestClient;
  let host: string;
  let otherHost: string;
  let traveller: string;

  async function account(email: string, roles: string[]): Promise<string> {
    await client.request('POST', '/accounts', { email, password: 'secret-pass', roles });
    return (await client.request('POST', '/accounts/login', { email, password: 'secret-pass' })).body.token;
  }

  beforeEach(async () => {
    client = await startTestApplication();
    host = await account('host@example.com', ['host']);
    otherHost = await account('other@example.com', ['host', 'traveller']);
    traveller = await account('traveller@example.com', ['traveller']);
  });
  afterEach(async () => {
    await client.close();
  });

  const create = (body: unknown, token = host) => client.request('POST', '/listings', body, token);
  const get = (id: string, token?: string) => client.request('GET', `/listings/${id}`, undefined, token);
  const move = (id: string, action: string, token = host) =>
    client.request('POST', `/listings/${id}/${action}`, undefined, token);
  const replace = (id: string, body: unknown, token = host) => client.request('PUT', `/listings/${id}`, body, token);
  const mine = (token: string) => client.request('GET', '/listings/mine', undefined, token);
  async function listing(token = host, body: unknown = description): Promise<string> {
    const response = await create(body, token);
    expect(response.status).toBe(201);
    return response.body.id;
  }

  describe('creating a listing', () => {
    it('creates a draft of the host’s, and answers its id', async () => {
      const id = await listing();
      expect(typeof id).toBe('string');
      const response = await get(id, host);
      expect(response.status).toBe(200);
      const me = (await client.request('GET', '/accounts/me', undefined, host)).body;
      expect(response.body).toEqual({
        id,
        hostId: me.id,
        ...description,
        status: 'draft',
        minNights: 1,
        maxNights: 365,
        touristTax: 0,
        bookingMode: 'instant',
      });
    });

    it('refuses an account that is not a host with 403', async () => {
      expect((await create(description, traveller)).status).toBe(403);
    });

    it('refuses anyone not signed in with 401', async () => {
      expect((await client.request('POST', '/listings', description)).status).toBe(401);
    });

    it.each<[string, unknown]>([
      ['no body', undefined],
      ['an array body', []],
      ...Object.keys(description).map((field): [string, unknown] => [
        `no ${field}`,
        { ...description, [field]: undefined },
      ]),
      ['a title that is not a string', { ...description, title: 1 }],
      ['a capacity that is not a number', { ...description, capacity: '4' }],
      ['a nightly price that is not a number', { ...description, nightlyPrice: '12000' }],
      ['a cleaning fee that is not a number', { ...description, cleaningFee: null }],
      ['a policy that is not a string', { ...description, cancellationPolicy: 1 }],
    ])('refuses %s with 400', async (_case, body) => {
      expect((await create(body)).status).toBe(400);
    });

    it.each([
      ['an empty title', { title: '' }],
      ['a title of only spaces', { title: '   ' }],
      ['a title of 101 characters', { title: 'a'.repeat(101) }],
      ['a blank city', { city: '  ' }],
      ['an empty city', { city: '' }],
      ['a capacity of 0', { capacity: 0 }],
      ['a capacity of 17', { capacity: 17 }],
      ['a fractional capacity', { capacity: 2.5 }],
      ['a nightly price of 99', { nightlyPrice: 99 }],
      ['a fractional nightly price', { nightlyPrice: 150.5 }],
      ['a negative cleaning fee', { cleaningFee: -1 }],
      ['a fractional cleaning fee', { cleaningFee: 0.5 }],
      ['an unknown cancellation policy', { cancellationPolicy: 'lenient' }],
      ['a policy in another case', { cancellationPolicy: 'Strict' }],
    ])('refuses %s with 422', async (_case, change) => {
      expect((await create({ ...description, ...change })).status).toBe(422);
    });

    it.each([
      ['a title of 1 character', { title: 'a' }],
      ['a title of 100 characters', { title: 'é'.repeat(100) }],
      ['a capacity of 1', { capacity: 1 }],
      ['a capacity of 16', { capacity: 16 }],
      ['a nightly price of 100', { nightlyPrice: 100 }],
      ['a cleaning fee of 0', { cleaningFee: 0 }],
      ['the flexible policy', { cancellationPolicy: 'flexible' }],
      ['the strict policy', { cancellationPolicy: 'strict' }],
    ])('accepts %s', async (_case, change) => {
      const id = await listing(host, { ...description, ...change });
      expect((await get(id, host)).body).toMatchObject(change);
    });
  });

  describe('changing it', () => {
    const changed = {
      title: 'Loft',
      city: 'Utrecht',
      capacity: 2,
      nightlyPrice: 9000,
      cleaningFee: 0,
      cancellationPolicy: 'strict',
    };

    it.each([[[]], [['publish']], [['publish', 'suspend']]])(
      'lets the host replace the description after %j',
      async moves => {
        const id = await listing();
        for (const action of moves) expect((await move(id, action)).status).toBe(204);
        expect((await replace(id, changed)).status).toBe(204);
        expect((await get(id, host)).body).toMatchObject(changed);
      },
    );

    it('keeps the status when the description is replaced', async () => {
      const id = await listing();
      await move(id, 'publish');
      await replace(id, changed);
      expect((await get(id, host)).body.status).toBe('published');
    });

    it('refuses to change an archived listing with 409', async () => {
      const id = await listing();
      await move(id, 'archive');
      expect((await replace(id, changed)).status).toBe(409);
      expect((await get(id, host)).body).toMatchObject(description);
    });

    it('refuses an invalid description with 400 or 422, and keeps the old one', async () => {
      const id = await listing();
      expect((await replace(id, { ...changed, capacity: 20 })).status).toBe(422);
      expect((await replace(id, { ...changed, city: undefined })).status).toBe(400);
      expect((await get(id, host)).body).toMatchObject(description);
    });

    it('refuses anyone but its host: 403 when they can see it, 404 when they cannot', async () => {
      const id = await listing();
      expect((await replace(id, changed, otherHost)).status).toBe(404);
      await move(id, 'publish');
      expect((await replace(id, changed, otherHost)).status).toBe(403);
      expect((await replace(id, changed, traveller)).status).toBe(403);
      expect((await client.request('PUT', `/listings/${id}`, changed)).status).toBe(401);
      expect((await get(id)).body).toMatchObject(description);
    });

    it('answers 404 for a listing that does not exist', async () => {
      expect((await replace('no-such-listing', changed)).status).toBe(404);
    });
  });

  describe('its life', () => {
    const status = async (id: string) => (await get(id, host)).body.status;

    it('publishes a draft', async () => {
      const id = await listing();
      expect((await move(id, 'publish')).status).toBe(204);
      expect(await status(id)).toBe('published');
    });

    it('suspends a published listing, and publishes it again', async () => {
      const id = await listing();
      await move(id, 'publish');
      expect((await move(id, 'suspend')).status).toBe(204);
      expect(await status(id)).toBe('suspended');
      expect((await move(id, 'publish')).status).toBe(204);
      expect(await status(id)).toBe('published');
    });

    it.each([[[]], [['publish']], [['publish', 'suspend']]])('archives a listing after %j', async moves => {
      const id = await listing();
      for (const action of moves) await move(id, action);
      expect((await move(id, 'archive')).status).toBe(204);
      expect(await status(id)).toBe('archived');
    });

    it.each([
      ['publish a published listing', ['publish'], 'publish', 'published'],
      ['suspend a draft', [], 'suspend', 'draft'],
      ['suspend a suspended listing', ['publish', 'suspend'], 'suspend', 'suspended'],
      ['publish an archived listing', ['archive'], 'publish', 'archived'],
      ['suspend an archived listing', ['publish', 'archive'], 'suspend', 'archived'],
      ['archive an archived listing', ['archive'], 'archive', 'archived'],
    ])('refuses to %s with 409', async (_case, moves, action, kept) => {
      const id = await listing();
      for (const earlier of moves) await move(id, earlier);
      expect((await move(id, action)).status).toBe(409);
      expect(await status(id)).toBe(kept);
    });

    it.each(['publish', 'suspend', 'archive'])('lets only its host %s it', async action => {
      const id = await listing();
      expect((await move(id, action, otherHost)).status).toBe(404);
      await move(id, 'publish');
      expect((await move(id, action, otherHost)).status).toBe(403);
      expect((await client.request('POST', `/listings/${id}/${action}`)).status).toBe(401);
      expect((await move('no-such-listing', action)).status).toBe(404);
    });
  });

  describe('who sees it', () => {
    it('shows a published listing to anyone, signed in or not', async () => {
      const id = await listing();
      await move(id, 'publish');
      for (const token of [undefined, traveller, otherHost, host]) {
        const response = await get(id, token);
        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({ id, ...description, status: 'published' });
      }
    });

    it.each([[[]], [['publish', 'suspend']], [['archive']]])(
      'shows a listing after %j to its host only; to anyone else it does not exist',
      async moves => {
        const id = await listing();
        for (const action of moves) await move(id, action);
        expect((await get(id, host)).status).toBe(200);
        const missing = await get('no-such-listing', traveller);
        for (const token of [undefined, traveller, otherHost, 'made-up']) {
          const response = await get(id, token);
          expect(response.status).toBe(404);
          expect(response.body).toEqual(missing.body);
        }
      },
    );
  });

  describe('the host’s listings', () => {
    it('lists the host’s own listings, whatever their state, the most recently created first', async () => {
      const first = await listing(host, { ...description, title: 'First' });
      const second = await listing(host, { ...description, title: 'Second' });
      const third = await listing(host, { ...description, title: 'Third' });
      await listing(otherHost);
      await move(first, 'archive');
      await move(second, 'publish');
      await move(second, 'suspend');

      const response = await mine(host);
      expect(response.status).toBe(200);
      expect(response.body.map((l: { id: string }) => l.id)).toEqual([third, second, first]);
      expect(response.body.map((l: { status: string }) => l.status)).toEqual(['draft', 'suspended', 'archived']);
      expect(response.body[0]).toEqual((await get(third, host)).body);
    });

    it('answers an empty list to an account with no listing', async () => {
      expect(await mine(traveller)).toEqual({ status: 200, body: [] });
    });

    it('refuses anyone not signed in with 401', async () => {
      expect((await client.request('GET', '/listings/mine')).status).toBe(401);
    });
  });
});
