import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The search over HTTP, as a traveller sees it: anyone may search, signed in or not. The listings a host publishes
 * are made by the listings API, as any client makes them; the search answers at once.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

/** Follows an operation to its outcome, as the one who sent it may. */
async function settled(operationId: string, token?: string): Promise<{ status: string; result?: { id: string } }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as { status: string; result?: { id: string } };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

/** Sends a command and follows it to its outcome, which must be a success. */
async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  const record = await settled(((await accepted.json()) as { operationId: string }).operationId, token);
  expect(record.status).toBe('SUCCESS');
  return record;
}

async function host(email: string): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['host'] });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

/** Drafts a listing, and publishes it unless `published` is false. Returns its id. */
async function listing(
  token: string,
  overrides: { city?: string; capacity?: number; nightlyPrice?: number; published?: boolean } = {},
): Promise<string> {
  const drafted = await command(
    'POST',
    '/listings',
    {
      title: 'A place',
      city: overrides.city ?? 'Lisbon',
      capacity: overrides.capacity ?? 2,
      nightlyPrice: overrides.nightlyPrice ?? 10000,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
    },
    token,
  );
  const id = drafted.result!.id;
  if (overrides.published !== false) await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

async function search(query: string) {
  return request('GET', `/listings${query}`);
}

/** A search as a reader whose browser says which languages it takes (feature 85). */
async function searchIn(query: string, acceptLanguage: string | undefined) {
  return fetch(`${api}/listings${query}`, {
    headers: acceptLanguage === undefined ? {} : { 'accept-language': acceptLanguage },
  });
}

describe('Listings → Booking', () => {
  it('finds a listing by the id its host was answered, in the country the host last set', async () => {
    const token = await host('search-countries@example.com');
    const drafted = await command(
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lyon',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
        country: 'IT',
      },
      token,
    );
    const id = drafted.result!.id;
    await command('POST', `/listings/${id}/publish`, undefined, token);

    const before = (await (await search('?city=Lyon')).json()) as { id: string; country: string }[];
    expect(before).toEqual([expect.objectContaining({ id, country: 'IT' })]);

    await command('PUT', `/listings/${id}/country`, { country: 'DE' }, token);
    const after = (await (await search('?city=Lyon')).json()) as { id: string; country: string }[];
    expect(after).toEqual([expect.objectContaining({ id, country: 'DE' })]);
  });
});

describe('Listings → Booking', () => {
  it('answers each found listing in the best match for the Accept-Language, and finds the same listings whatever it is', async () => {
    const token = await host('search-languages@example.com');
    const drafted = await command(
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Coimbra',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      token,
    );
    const id = drafted.result!.id;
    await command('POST', `/listings/${id}/publish`, undefined, token);
    await command(
      'PUT',
      `/listings/${id}/translations/pt-br`,
      { title: 'Um lugar', description: 'Perto do mar' },
      token,
    );

    const english = (await (await searchIn('?city=Coimbra', undefined)).json()) as { id: string }[];
    const portuguese = (await (await searchIn('?city=Coimbra', 'pt-BR, en;q=0.5')).json()) as Record<string, unknown>[];

    expect(english).toEqual([
      expect.objectContaining({ id, title: 'A place', description: '', language: 'en', defaultLanguage: 'en' }),
    ]);
    expect(portuguese).toEqual([
      expect.objectContaining({
        id,
        title: 'Um lugar',
        description: 'Perto do mar',
        language: 'pt-BR',
        defaultLanguage: 'en',
      }),
    ]);
  });
});

describe('GET /listings', () => {
  let token: string;
  let cheap: string;
  let dear: string;
  let porto: string;
  let suspended: string;
  let draft: string;
  beforeAll(async () => {
    token = await host('search-host@example.com');
    dear = await listing(token, { nightlyPrice: 15000 });
    cheap = await listing(token, { nightlyPrice: 9000, capacity: 4 });
    porto = await listing(token, { city: 'Porto', nightlyPrice: 5000 });
    suspended = await listing(token, { nightlyPrice: 5000 });
    await command('POST', `/listings/${suspended}/suspend`, undefined, token);
    draft = await listing(token, { nightlyPrice: 5000, published: false });
  });

  it('finds the published listings of the city, cheapest first, whatever the case of the city', async () => {
    const response = await search('?city=LISBON');
    expect(response.status).toBe(200);
    const found = (await response.json()) as { id: string }[];
    expect(found.map(each => each.id)).toEqual([cheap, dear]);
    expect(found).not.toContainEqual(expect.objectContaining({ id: suspended }));
    expect(found).not.toContainEqual(expect.objectContaining({ id: draft }));
    expect(found.map(each => each.id)).not.toContain(porto);
  });

  it('answers each listing with the fields a search shows', async () => {
    const found = (await (await search('?city=Lisbon')).json()) as Record<string, unknown>[];
    expect(Object.keys(found[0]).sort()).toEqual(
      [
        'bookingMode',
        'cancellationPolicy',
        'capacity',
        'city',
        'cleaningFee',
        'country',
        'currency',
        'defaultLanguage',
        'description',
        'example',
        'free',
        'freeMaxNights',
        'freeCardRequired',
        'hostId',
        'id',
        'language',
        'location',
        'nightlyPrice',
        'photos',
        'rating',
        'settings',
        'status',
        'title',
        'venue',
        'verified',
        'verifiedAt',
      ].sort(),
    );
    expect(found[0]).toMatchObject({
      city: 'Lisbon',
      location: null,
      photos: [],
      status: 'published',
      nightlyPrice: 9000,
      rating: null,
      verified: false,
      verifiedAt: null,
      example: false,
    });
  });

  it('keeps the listings that take the guests, one guest when none is given', async () => {
    const twoGuests = (await (await search('?city=Lisbon&guests=3')).json()) as { id: string }[];
    expect(twoGuests.map(each => each.id)).toEqual([cheap]);
    const oneGuest = (await (await search('?city=Lisbon')).json()) as { id: string }[];
    expect(oneGuest.map(each => each.id)).toEqual([cheap, dear]);
  });

  it('answers the same listings for a stay of nights, while no night is blocked', async () => {
    const stay = (await (await search('?city=Lisbon&checkIn=2027-03-01&checkOut=2027-03-04')).json()) as {
      id: string;
    }[];
    expect(stay.map(each => each.id)).toEqual([cheap, dear]);
  });

  it.each([
    ['no city', '?guests=2'],
    ['a check-in without a check-out', '?city=Lisbon&checkIn=2027-03-01'],
    ['a check-out without a check-in', '?city=Lisbon&checkOut=2027-03-04'],
    ['a check-out on the check-in', '?city=Lisbon&checkIn=2027-03-01&checkOut=2027-03-01'],
    ['no guests', '?city=Lisbon&guests=0'],
    ['a fraction of a guest', '?city=Lisbon&guests=1.5'],
  ])('refuses a search with %s as a 400', async (_, query) => {
    const response = await search(query);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: expect.any(String), message: expect.any(String) });
  });

  it.each([
    ['SearchNeedsCityOrArea', '?guests=2'],
    ['UnknownRegion', '?region=FR-XYZ'],
    ['DatesNotPaired', '?city=Lisbon&checkIn=2027-03-01'],
    ['InvalidMinRating', '?city=Lisbon&minRating=9'],
    ['UnknownCancellationFilter', '?city=Lisbon&cancellation=strict'],
    ['InvalidInstantFilter', '?city=Lisbon&instant=yes'],
    ['InvalidVerifiedFilter', '?city=Lisbon&verified=1'],
  ])('names the rule %s a refused search broke, for a client to say it in its words', async (rule, query) => {
    const response = await search(query);
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toBe(rule);
  });
});

describe('GET /listings with filters', () => {
  let token: string;
  let cheapWithPets: string;
  let midWithPets: string;
  let dearNoPets: string;
  beforeAll(async () => {
    token = await host('search-filter-host@example.com');
    cheapWithPets = await listing(token, { city: 'Madrid', nightlyPrice: 8000 });
    await command('PUT', `/listings/${cheapWithPets}/amenities`, { amenities: ['wifi', 'pool'] }, token);
    await command(
      'PUT',
      `/listings/${cheapWithPets}/house-rules`,
      { pets: true, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
      token,
    );
    midWithPets = await listing(token, { city: 'Madrid', nightlyPrice: 10000 });
    await command('PUT', `/listings/${midWithPets}/amenities`, { amenities: ['wifi'] }, token);
    await command(
      'PUT',
      `/listings/${midWithPets}/house-rules`,
      { pets: true, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
      token,
    );
    dearNoPets = await listing(token, { city: 'Madrid', nightlyPrice: 12000 });
    await command('PUT', `/listings/${dearNoPets}/amenities`, { amenities: ['wifi', 'pool'] }, token);
    await command('PUT', `/listings/${dearNoPets}/settings`, { settings: ['city-view', 'city'] }, token);
  });

  it('keeps the listings at or under the highest nightly price, in the order of the search', async () => {
    const found = (await (await search('?city=Madrid&maxPrice=10000')).json()) as { id: string }[];
    expect(found.map(each => each.id)).toEqual([cheapWithPets, midWithPets]);
  });

  it('keeps the listings that have every amenity named', async () => {
    const found = (await (await search('?city=Madrid&amenities=wifi,pool')).json()) as { id: string }[];
    expect(found.map(each => each.id)).toEqual([cheapWithPets, dearNoPets]);
  });

  it('keeps the listings that have every setting named, and shows the settings of each (ADR 122)', async () => {
    const found = (await (await search('?city=Madrid&settings=city,city-view')).json()) as {
      id: string;
      settings: string[];
    }[];
    expect(found.map(each => ({ id: each.id, settings: each.settings }))).toEqual([
      { id: dearNoPets, settings: ['city', 'city-view'] },
    ]);
  });

  it('keeps the listings that allow pets when pets=true, and nothing when pets=false', async () => {
    const withPets = (await (await search('?city=Madrid&pets=true')).json()) as { id: string }[];
    expect(withPets.map(each => each.id)).toEqual([cheapWithPets, midWithPets]);
    const all = (await (await search('?city=Madrid&pets=false')).json()) as { id: string }[];
    expect(all.map(each => each.id)).toEqual([cheapWithPets, midWithPets, dearNoPets]);
  });

  it('keeps the listings booked at once with instant=true, and the flexible ones with cancellation=flexible', async () => {
    expect((await command('PUT', `/listings/${midWithPets}/booking-mode`, { mode: 'request' }, token)).status).toBe(
      'SUCCESS',
    );
    const instant = (await (await search('?city=Madrid&instant=true')).json()) as { id: string }[];
    expect(instant.map(each => each.id)).not.toContain(midWithPets);
    expect(instant.map(each => each.id)).toContain(cheapWithPets);
    // Every listing found says how it is booked, so a traveller who wants it at once is not sent a request.
    const modes = (await (await search('?city=Madrid')).json()) as { id: string; bookingMode: string }[];
    expect(modes.find(each => each.id === midWithPets)?.bookingMode).toBe('request');
    expect(modes.find(each => each.id === cheapWithPets)?.bookingMode).toBe('instant');
    const flexible = (await (await search('?city=Madrid&cancellation=flexible')).json()) as {
      id: string;
      cancellationPolicy: string;
    }[];
    expect(flexible.every(each => each.cancellationPolicy === 'flexible')).toBe(true);
    await command('PUT', `/listings/${midWithPets}/booking-mode`, { mode: 'instant' }, token);
  });

  it('keeps no unverified and no unrated listing with verified=true or minRating', async () => {
    expect(await (await search('?city=Madrid&verified=true')).json()).toEqual([]);
    expect(await (await search('?city=Madrid&minRating=1')).json()).toEqual([]);
  });

  it('applies the filters together', async () => {
    const found = (await (await search('?city=Madrid&maxPrice=9000&amenities=pool&pets=true')).json()) as {
      id: string;
    }[];
    expect(found.map(each => each.id)).toEqual([cheapWithPets]);
  });

  it.each([
    ['a highest price below 0', '?city=Madrid&maxPrice=-1'],
    ['a highest price that is not a number', '?city=Madrid&maxPrice=cheap'],
    ['an amenity outside the list', '?city=Madrid&amenities=wifi,jacuzzi'],
    ['a setting outside the list', '?city=Madrid&settings=city,moon'],
    ['pets that are neither true nor false', '?city=Madrid&pets=yes'],
  ])('refuses a search with %s as a 400', async (_, query) => {
    const response = await search(query);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: expect.any(String), message: expect.any(String) });
  });
});

/** The day `days` after today, in UTC, written YYYY-MM-DD: the dates a window is tested at, whatever the day it runs. */
const dayAhead = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

describe('GET /listings under the booking window of a host', () => {
  it('does not find a listing for dates that start outside its window, and finds it for dates inside', async () => {
    const hostToken = await host('search-window-host@example.com');
    const id = await listing(hostToken, { city: 'Faro' });
    expect(
      (await command('PUT', `/listings/${id}/booking-window`, { minNoticeDays: 3, maxAdvanceDays: 10 }, hostToken))
        .status,
    ).toBe('SUCCESS');

    const found = async (checkIn: string, checkOut: string) =>
      ((await (await search(`?city=Faro&checkIn=${checkIn}&checkOut=${checkOut}`)).json()) as { id: string }[]).map(
        each => each.id,
      );
    expect(await found(dayAhead(2), dayAhead(4))).not.toContain(id);
    expect(await found(dayAhead(11), dayAhead(13))).not.toContain(id);
    expect(await found(dayAhead(5), dayAhead(7))).toContain(id);
  });
});

describe('GET /listings under the arrival days of a host', () => {
  it('does not find a listing for dates that start or end on a day its host does not take, and finds it for dates that do', async () => {
    const hostToken = await host('search-arrival-host@example.com');
    const id = await listing(hostToken, { city: 'Faro' });
    expect(
      (
        await command(
          'PUT',
          `/listings/${id}/arrival-days`,
          { checkInDays: ['saturday'], checkOutDays: ['saturday'] },
          hostToken,
        )
      ).status,
    ).toBe('SUCCESS');

    const found = async (checkIn: string, checkOut: string) =>
      ((await (await search(`?city=Faro&checkIn=${checkIn}&checkOut=${checkOut}`)).json()) as { id: string }[]).map(
        each => each.id,
      );
    const saturday = nextWeekday(6, 10);
    const sunday = nextWeekday(0, 10);
    const addDays = (day: string, days: number) =>
      new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
    expect(await found(sunday, addDays(sunday, 6))).not.toContain(id);
    expect(await found(saturday, addDays(saturday, 8))).not.toContain(id);
    expect(await found(saturday, addDays(saturday, 7))).toContain(id);
  });
});

/** The first day from `days` ahead that falls on the weekday (0 is sunday, 6 saturday) in UTC, written YYYY-MM-DD. */
function nextWeekday(weekday: number, days: number): string {
  let day = new Date(Date.now() + days * 86_400_000);
  while (day.getUTCDay() !== weekday) day = new Date(day.getTime() + 86_400_000);
  return day.toISOString().slice(0, 10);
}
