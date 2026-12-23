import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Holds over HTTP: a traveller holds nights, which are then taken for everyone else (quote, booking, hold, block,
 * search, calendar) but stay theirs to quote and book; a booking of theirs uses the hold up; a release, or its time
 * passing, frees the nights at once; and a fourth hold running is refused.
 */
type Settled = { status: string; result?: { id: string }; error?: string };

function client(app: () => FastifyApplication) {
  const api = () => `${app().address}/${app().apiPrefix}`;
  const request = (method: string, path: string, body?: unknown, token?: string) =>
    fetch(`${api()}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

  async function settled(operationId: string, token?: string): Promise<Settled> {
    for (let attempt = 0; attempt < 200; attempt++) {
      const record = (await (await request('GET', `/operations/${operationId}`, undefined, token)).json()) as Settled;
      if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    throw new Error('The operation never ended');
  }

  async function command(method: string, path: string, body: unknown, token: string) {
    const accepted = await request(method, path, body, token);
    expect(accepted.status).toBe(202);
    return settled(((await accepted.json()) as { operationId: string }).operationId, token);
  }

  async function account(email: string, roles: string[]): Promise<string> {
    const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
    await settled(((await accepted.json()) as { operationId: string }).operationId);
    const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
    return ((await login.json()) as { token: string }).token;
  }

  async function listing(token: string): Promise<string> {
    const drafted = await command(
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      token,
    );
    const id = drafted.result!.id;
    await command('POST', `/listings/${id}/publish`, undefined, token);
    return id;
  }

  const stay = (listingId: string, checkIn = '2027-03-02', checkOut = '2027-03-05', guests = 2) => ({
    listingId,
    checkIn,
    checkOut,
    guests,
  });
  const hold = (token: string, listingId: string, checkIn?: string, checkOut?: string, guests?: number) =>
    command('POST', '/holds', stay(listingId, checkIn, checkOut, guests), token);
  const quote = (token: string, listingId: string, checkIn?: string, checkOut?: string) =>
    command('POST', '/quotes', stay(listingId, checkIn, checkOut), token);
  const book = (token: string, quoteId: string) => command('POST', '/bookings', { quoteId }, token);
  const mine = async (token: string) => {
    const response = await request('GET', '/holds/mine', undefined, token);
    return { status: response.status, body: (await response.json()) as Record<string, unknown>[] };
  };
  const calendar = async (id: string, from: string, to: string) =>
    (await (await request('GET', `/listings/${id}/calendar?from=${from}&to=${to}`)).json()) as {
      date: string;
      available: boolean;
    }[];
  const found = async (query: string) =>
    ((await (await request('GET', `/listings?city=Lisbon&guests=2&${query}`)).json()) as { id: string }[]).map(
      l => l.id,
    );

  return { request, command, account, listing, hold, quote, book, mine, calendar, found };
}

describe('A hold', () => {
  let app: FastifyApplication;
  beforeAll(async () => {
    app = await createApplication();
    await app.start(0);
  });
  afterAll(() => app.stop());
  const { request, command, account, listing, hold, quote, book, mine, calendar, found } = client(() => app);

  it('takes its nights for everyone else, and leaves them to its traveller, whose booking uses it up', async () => {
    const host = await account('host-hold-1@example.com', ['host']);
    const holder = await account('traveller-hold-1@example.com', ['traveller']);
    const other = await account('other-hold-1@example.com', ['traveller']);
    const id = await listing(host);

    const earlierQuote = (await quote(other, id)).result!.id;

    const held = await hold(holder, id);
    expect(held.status).toBe('SUCCESS');
    const holdId = held.result!.id;

    const { status, body } = await mine(holder);
    expect(status).toBe(200);
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({
      id: holdId,
      listingId: id,
      checkIn: '2027-03-02',
      checkOut: '2027-03-05',
      guests: 2,
    });
    const expiresInMs = Date.parse(body[0].expiresAt as string) - Date.now();
    expect(expiresInMs).toBeGreaterThan(890_000);
    expect(expiresInMs).toBeLessThanOrEqual(900_000);
    expect((await mine(other)).body).toEqual([]);

    // Taken for everyone else.
    expect((await quote(other, id, '2027-03-04', '2027-03-06')).status).toBe('ERROR');
    expect((await book(other, earlierQuote)).error).toBe('NightsNotAvailable');
    expect((await hold(other, id, '2027-03-03', '2027-03-04')).status).toBe('ERROR');
    expect(
      (await command('POST', `/listings/${id}/block`, { from: '2027-03-02', to: '2027-03-03' }, host)).status,
    ).toBe('ERROR');
    expect(await found('checkIn=2027-03-02&checkOut=2027-03-03')).not.toContain(id);
    expect((await calendar(id, '2027-03-01', '2027-03-06')).map(n => n.available)).toEqual([
      true,
      false,
      false,
      false,
      true,
    ]);

    // Its traveller quotes and books them; the booking uses the hold up, and frees the nights it does not book.
    const own = await quote(holder, id, '2027-03-02', '2027-03-04');
    expect(own.status).toBe('SUCCESS');
    expect((await book(holder, own.result!.id)).status).toBe('SUCCESS');
    expect((await mine(holder)).body).toEqual([]);
    expect((await calendar(id, '2027-03-01', '2027-03-06')).map(n => n.available)).toEqual([
      true,
      false,
      false,
      true,
      true,
    ]);
    expect((await command('POST', `/holds/${holdId}/release`, undefined, holder)).status).toBe('ERROR');
  });

  it('is released by its traveller only, and its nights are free again at once', async () => {
    const host = await account('host-hold-2@example.com', ['host']);
    const holder = await account('traveller-hold-2@example.com', ['traveller']);
    const other = await account('other-hold-2@example.com', ['traveller']);
    const id = await listing(host);
    const holdId = (await hold(holder, id)).result!.id;

    expect((await command('POST', `/holds/${holdId}/release`, undefined, other)).error).toBe('HoldNotTheTravellers');
    expect((await command('POST', `/holds/no-such-hold/release`, undefined, holder)).status).toBe('ERROR');
    expect((await command('POST', `/holds/${holdId}/release`, undefined, holder)).status).toBe('SUCCESS');

    expect((await mine(holder)).body).toEqual([]);
    expect((await calendar(id, '2027-03-02', '2027-03-05')).every(n => n.available)).toBe(true);
    expect((await quote(other, id)).status).toBe('SUCCESS');
  });

  it('is refused for what a quote refuses, beyond three running, and to nobody signed in', async () => {
    const host = await account('host-hold-3@example.com', ['host']);
    const holder = await account('traveller-hold-3@example.com', ['traveller']);
    const id = await listing(host);

    expect((await hold(host, id)).status).toBe('ERROR');
    expect((await hold(holder, id, '2027-03-02', '2027-03-05', 3)).error).toBe('TooManyGuests');
    expect((await hold(holder, id, '2020-01-02', '2020-01-05')).status).toBe('ERROR');
    expect((await hold(holder, 'no-such-listing')).status).toBe('ERROR');

    expect((await hold(holder, id, '2027-04-01', '2027-04-02')).status).toBe('SUCCESS');
    expect((await hold(holder, id, '2027-04-03', '2027-04-04')).status).toBe('SUCCESS');
    expect((await hold(holder, id, '2027-04-05', '2027-04-06')).status).toBe('SUCCESS');
    expect((await hold(holder, id, '2027-04-07', '2027-04-08')).error).toBe('TooManyHolds');

    expect((await request('POST', '/holds', { listingId: id, checkIn: '2027-03-02' }, holder)).status).toBe(400);
    expect(
      (await request('POST', '/holds', { listingId: id, checkIn: '2027-03-02', checkOut: '2027-03-03', guests: 1 }))
        .status,
    ).toBe(401);
    expect((await request('GET', '/holds/mine')).status).toBe(401);
  });
});

describe('A hold past its time', () => {
  let app: FastifyApplication;
  beforeAll(async () => {
    app = await createApplication({ holdTtlSeconds: 1 });
    await app.start(0);
  });
  afterAll(() => app.stop());
  const { account, listing, hold, quote, mine, calendar } = client(() => app);

  it('has ended with nobody acting: its nights are free and it is no longer listed', async () => {
    const host = await account('host-hold-4@example.com', ['host']);
    const holder = await account('traveller-hold-4@example.com', ['traveller']);
    const other = await account('other-hold-4@example.com', ['traveller']);
    const id = await listing(host);

    expect((await hold(holder, id)).status).toBe('SUCCESS');
    expect((await quote(other, id)).status).toBe('ERROR');

    await new Promise(resolve => setTimeout(resolve, 1100));
    expect((await mine(holder)).body).toEqual([]);
    expect((await calendar(id, '2027-03-02', '2027-03-05')).every(n => n.available)).toBe(true);
    expect((await quote(other, id)).status).toBe('SUCCESS');
  });
});

describe('Holds together: POST /holds/together (the group-holds storm)', () => {
  let app: FastifyApplication;
  beforeAll(async () => {
    app = await createApplication();
    await app.start(0);
  });
  afterAll(() => app.stop());
  const { request, command, account, listing, hold, quote, book, mine, calendar } = client(() => app);

  type Together = { groupId: string; holdIds: string[] };
  const together = (
    token: string,
    stays: { listingId: string; guests: number }[],
    checkIn = '2027-03-02',
    checkOut = '2027-03-05',
  ) => command('POST', '/holds/together', { checkIn, checkOut, stays }, token);
  const rooms = async (host: string, count: number) => {
    const ids: string[] = [];
    for (let index = 0; index < count; index++) ids.push(await listing(host));
    return ids;
  };
  const free = async (id: string) => (await calendar(id, '2027-03-02', '2027-03-05')).every(n => n.available);

  it('holds ten rooms in one decision, as one group with one end, each hold answered in the order of the stays', async () => {
    const host = await account('host-together-1@example.com', ['host']);
    const holder = await account('traveller-together-1@example.com', ['traveller']);
    const ids = await rooms(host, 10);

    const held = await together(
      holder,
      ids.map(listingId => ({ listingId, guests: 2 })),
    );
    expect(held.status).toBe('SUCCESS');
    const { groupId, holdIds } = held.result as unknown as Together;
    expect(typeof groupId).toBe('string');
    expect(holdIds).toHaveLength(10);

    const { body } = await mine(holder);
    expect(body).toHaveLength(10);
    const byId = new Map(body.map(each => [each.id as string, each]));
    expect(holdIds.map(id => byId.get(id)?.listingId)).toEqual(ids);
    expect(new Set(body.map(each => each.groupId))).toEqual(new Set([groupId]));
    expect(new Set(body.map(each => each.expiresAt)).size).toBe(1);
    for (const id of ids) expect(await free(id)).toBe(false);
  });

  it('holds all or none: the first refusal by its name refuses the group, and nothing is held', async () => {
    const host = await account('host-together-2@example.com', ['host']);
    const holder = await account('traveller-together-2@example.com', ['traveller']);
    const [first, second, third] = await rooms(host, 3);

    const refused = await together(holder, [
      { listingId: first, guests: 2 },
      { listingId: second, guests: 3 },
      { listingId: third, guests: 2 },
    ]);
    expect(refused).toMatchObject({ status: 'ERROR', error: 'TooManyGuests' });
    expect((await mine(holder)).body).toEqual([]);
    for (const id of [first, second, third]) expect(await free(id)).toBe(true);

    const repeated = await together(holder, [
      { listingId: first, guests: 2 },
      { listingId: first, guests: 2 },
    ]);
    expect(repeated.error).toBe('HoldGroupRepeatsListing');
    expect((await together(holder, [])).error).toBe('HoldGroupSizeOutOfRange');

    expect(
      (await request('POST', '/holds/together', { checkIn: '2027-03-02', checkOut: '2027-03-05' }, holder)).status,
    ).toBe(400);
    expect(
      (
        await request('POST', '/holds/together', {
          checkIn: '2027-03-02',
          checkOut: '2027-03-05',
          stays: [{ listingId: first, guests: 2 }],
        })
      ).status,
    ).toBe(401);
  });

  it('counts the group as one stay: a group and two holds are three, and the fourth stay is refused', async () => {
    const host = await account('host-together-3@example.com', ['host']);
    const holder = await account('traveller-together-3@example.com', ['traveller']);
    const [first, second, third] = await rooms(host, 3);

    expect(
      (
        await together(holder, [
          { listingId: first, guests: 2 },
          { listingId: second, guests: 2 },
        ])
      ).status,
    ).toBe('SUCCESS');
    expect((await hold(holder, third, '2027-04-01', '2027-04-02')).status).toBe('SUCCESS');
    expect((await hold(holder, third, '2027-04-03', '2027-04-04')).status).toBe('SUCCESS');
    expect((await mine(holder)).body).toHaveLength(4);

    expect((await hold(holder, third, '2027-04-05', '2027-04-06')).error).toBe('TooManyHolds');
    expect((await together(holder, [{ listingId: third, guests: 2 }], '2027-05-02', '2027-05-05')).error).toBe(
      'TooManyHolds',
    );
    expect((await mine(holder)).body.filter(each => each.groupId === null)).toHaveLength(2);
  });

  it('releases every hold of the group when one is released, and keeps the one a booking used', async () => {
    const host = await account('host-together-4@example.com', ['host']);
    const holder = await account('traveller-together-4@example.com', ['traveller']);
    const [booked, second, third] = await rooms(host, 3);
    const { holdIds } = (
      await together(holder, [
        { listingId: booked, guests: 2 },
        { listingId: second, guests: 2 },
        { listingId: third, guests: 2 },
      ])
    ).result as unknown as Together;

    // The first room is booked: its booking uses its own hold, and the others still run.
    const own = await quote(holder, booked);
    expect((await book(holder, own.result!.id)).status).toBe('SUCCESS');
    expect((await mine(holder)).body.map(each => each.id)).toEqual(expect.arrayContaining([holdIds[1], holdIds[2]]));
    expect((await mine(holder)).body).toHaveLength(2);

    expect((await command('POST', `/holds/${holdIds[1]}/release`, undefined, holder)).status).toBe('SUCCESS');
    expect((await mine(holder)).body).toEqual([]);
    expect(await free(second)).toBe(true);
    expect(await free(third)).toBe(true);
    expect(await free(booked)).toBe(false);
    expect((await command('POST', `/holds/${holdIds[2]}/release`, undefined, holder)).error).toBe('HoldNotRunning');
  });
});

describe('Holds asked at once, with locks on resources (ADR 217)', () => {
  let app: FastifyApplication;
  beforeAll(async () => {
    app = await createApplication({ writeLocks: 'resources' });
    await app.start(0);
  });
  afterAll(() => app.stop());
  const { account, listing, hold, mine } = client(() => app);

  it('keeps a traveller to three running holds when six are asked at once, on six listings', async () => {
    const host = await account('host-at-once@example.com', ['host']);
    const holder = await account('traveller-at-once@example.com', ['traveller']);
    const listings = await Promise.all([1, 2, 3, 4, 5, 6].map(() => listing(host)));

    const outcomes = await Promise.all(listings.map(id => hold(holder, id)));

    expect(outcomes.filter(each => each.status === 'SUCCESS')).toHaveLength(3);
    expect(outcomes.filter(each => each.error === 'TooManyHolds')).toHaveLength(3);
    expect((await mine(holder)).body).toHaveLength(3);
  });

  it('holds the nights of one listing for one traveller only when six ask for them at once', async () => {
    const host = await account('host-same-nights@example.com', ['host']);
    const travellers = await Promise.all(
      [1, 2, 3, 4, 5, 6].map(n => account(`traveller-same-nights-${n}@example.com`, ['traveller'])),
    );
    const id = await listing(host);

    const outcomes = await Promise.all(travellers.map(token => hold(token, id)));

    expect(outcomes.filter(each => each.status === 'SUCCESS')).toHaveLength(1);
    expect(outcomes.filter(each => each.status === 'ERROR')).toHaveLength(5);
  });
});
