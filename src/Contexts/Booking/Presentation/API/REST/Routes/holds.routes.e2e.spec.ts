import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Holds over HTTP: a traveller holds nights, which are then taken for everyone else (quote, booking, hold, block,
 * search, calendar) but stay theirs to quote and book; a booking of theirs uses the hold up; a release, or its time
 * passing, frees the nights at once; and a fourth hold running is refused.
 */
type Settled = { status: string; result?: { id: string }; error?: { type: string } };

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
    expect((await book(other, earlierQuote)).error?.type).toBe('NightsNotAvailable');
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

    expect((await command('POST', `/holds/${holdId}/release`, undefined, other)).error?.type).toBe(
      'HoldNotTheTravellers',
    );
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
    expect((await hold(holder, id, '2027-03-02', '2027-03-05', 3)).error?.type).toBe('TooManyGuests');
    expect((await hold(holder, id, '2020-01-02', '2020-01-05')).status).toBe('ERROR');
    expect((await hold(holder, 'no-such-listing')).status).toBe('ERROR');

    expect((await hold(holder, id, '2027-04-01', '2027-04-02')).status).toBe('SUCCESS');
    expect((await hold(holder, id, '2027-04-03', '2027-04-04')).status).toBe('SUCCESS');
    expect((await hold(holder, id, '2027-04-05', '2027-04-06')).status).toBe('SUCCESS');
    expect((await hold(holder, id, '2027-04-07', '2027-04-08')).error?.type).toBe('TooManyHolds');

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
