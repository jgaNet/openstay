import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The listings API over HTTP, as a client sees it. A command is accepted at once and its outcome is
 * followed at /v1/operations/:id; a read answers at once. Hosts and travellers sign up and sign in
 * through the accounts API, as any client does.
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

/** Signs up (a command, followed to its outcome) and signs in. */
async function accountWith(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId, undefined);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

/** Follows an operation to its outcome, as the one who sent it may (GET /v1/operations/:id is the caller's). */
async function settled(
  operationId: string,
  token?: string,
): Promise<{ status: string; result?: { id: string }; error?: unknown }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as {
      status: string;
      result?: { id: string };
      error?: unknown;
    };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

/** Sends a command and follows it to its outcome, as a client does. */
async function command(method: string, path: string, body: unknown, token?: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

const flat = {
  title: 'A flat by the harbour',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 3000,
  cancellationPolicy: 'moderate',
};

describe('Accounts → Listings', () => {
  it('drafts a listing for a host with its country, and finds it by the id the request answered', async () => {
    const host = await accountWith('host.countries@example.com', ['host']);
    const outcome = await command('POST', '/listings', { ...flat, country: 'PT' }, host);
    expect(outcome).toMatchObject({ status: 'SUCCESS', result: { id: expect.any(String) } });

    const found = await request('GET', `/listings/${outcome.result!.id}`, undefined, host);
    expect(await found.json()).toMatchObject({ id: outcome.result!.id, country: 'PT' });
  });
});

describe('POST /v1/listings', () => {
  it('drafts a listing for a host, whose id is the operation result', async () => {
    const host = await accountWith('host.draft@example.com', ['host']);
    const outcome = await command('POST', '/listings', flat, host);

    expect(outcome).toMatchObject({ status: 'SUCCESS', result: { id: expect.any(String) } });
  });

  it('refuses a draft from an account that is not a host, as the operation error', async () => {
    const traveller = await accountWith('traveller.draft@example.com', ['traveller']);

    expect((await command('POST', '/listings', flat, traveller)).status).toBe('ERROR');
  });

  it('answers 401 to a caller nobody signed in', async () => {
    expect((await request('POST', '/listings', flat)).status).toBe(401);
  });

  it('refuses a value outside the rules as the operation error, and a bad shape with 400', async () => {
    const host = await accountWith('host.values@example.com', ['host']);

    for (const body of [
      { ...flat, title: '   ' },
      { ...flat, capacity: 17 },
      { ...flat, nightlyPrice: 99 },
      { ...flat, cancellationPolicy: 'lenient' },
    ]) {
      expect((await command('POST', '/listings', body, host)).status).toBe('ERROR');
    }
    expect((await request('POST', '/listings', { ...flat, capacity: '4' }, host)).status).toBe(400);
    expect((await request('POST', '/listings', { city: 'Lisbon' }, host)).status).toBe(400);
  });
});

describe('a listing through its life', () => {
  it('is hidden from anyone but its host while a draft, and seen by anyone once published', async () => {
    const host = await accountWith('host.life@example.com', ['host']);
    const { result } = await command('POST', '/listings', flat, host);
    const id = result?.id as string;

    expect((await request('GET', `/listings/${id}`)).status).toBe(404);
    expect(
      (await request('GET', `/listings/${id}`, undefined, await accountWith('other.life@example.com', ['traveller'])))
        .status,
    ).toBe(404);

    const mine = (await (await request('GET', `/listings/${id}`, undefined, host)).json()) as Record<string, unknown>;
    expect(mine).toMatchObject({ id, hostId: expect.any(String), status: 'draft', cancellationPolicy: 'moderate' });

    expect((await command('POST', `/listings/${id}/publish`, undefined, host)).status).toBe('SUCCESS');
    expect(await (await request('GET', `/listings/${id}`)).json()).toMatchObject({ id, status: 'published' });

    expect((await command('POST', `/listings/${id}/suspend`, undefined, host)).status).toBe('SUCCESS');
    expect((await request('GET', `/listings/${id}`)).status).toBe(404);

    expect((await command('POST', `/listings/${id}/publish`, undefined, host)).status).toBe('SUCCESS');
    expect((await command('POST', `/listings/${id}/archive`, undefined, host)).status).toBe('SUCCESS');
    expect((await command('POST', `/listings/${id}/publish`, undefined, host)).status).toBe('ERROR');
    expect((await request('GET', `/listings/${id}`)).status).toBe(404);
  });

  it('is changed by its host alone, and changed as a whole while it is not archived', async () => {
    const host = await accountWith('host.change@example.com', ['host']);
    const intruder = await accountWith('intruder.change@example.com', ['host']);
    const { result } = await command('POST', '/listings', flat, host);
    const id = result?.id as string;

    expect((await command('PUT', `/listings/${id}`, { ...flat, title: 'Hijacked' }, intruder)).status).toBe('ERROR');

    expect((await command('PUT', `/listings/${id}`, { ...flat, title: 'A house by the sea' }, host)).status).toBe(
      'SUCCESS',
    );
    expect(await (await request('GET', `/listings/${id}`, undefined, host)).json()).toMatchObject({
      title: 'A house by the sea',
    });
  });

  it('lists the host’s own listings, in every state, the most recently created first', async () => {
    const host = await accountWith('host.mine@example.com', ['host']);
    const first = (await command('POST', '/listings', { ...flat, title: 'First' }, host)).result?.id;
    const second = (await command('POST', '/listings', { ...flat, title: 'Second' }, host)).result?.id;
    await command('POST', `/listings/${second}/archive`, undefined, host);

    const mine = (await (await request('GET', '/listings/mine', undefined, host)).json()) as Array<{
      id: string;
      title: string;
      status: string;
    }>;
    expect(mine.map(listing => [listing.id, listing.title, listing.status])).toEqual([
      [second, 'Second', 'archived'],
      [first, 'First', 'draft'],
    ]);
  });

  it('answers 401 to a list of mine with no caller', async () => {
    expect((await request('GET', '/listings/mine')).status).toBe(401);
  });
});

const viewOf = async (id: string, token: string) =>
  (await (await request('GET', `/listings/${id}`, undefined, token)).json()) as Record<string, unknown>;

describe('PUT /v1/listings/{id}/settings and GET /v1/listing-settings (ADR 122)', () => {
  it('a host declares the settings, which replace the set before and read in the order of the list', async () => {
    const host = await accountWith('host.settings@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;

    expect(await viewOf(id, host)).toMatchObject({ settings: [] });
    expect(
      (await command('PUT', `/listings/${id}/settings`, { settings: ['cabin', 'countryside', 'hiking-nearby'] }, host))
        .status,
    ).toBe('SUCCESS');
    expect(await viewOf(id, host)).toMatchObject({ settings: ['countryside', 'hiking-nearby', 'cabin'] });
  });

  it('refuses a setting outside the list, one named twice, and a body that is not a list of names', async () => {
    const host = await accountWith('host.settings.refuse@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;

    const unknown = await command('PUT', `/listings/${id}/settings`, { settings: ['moon'] }, host);
    expect(unknown).toMatchObject({ status: 'ERROR', error: 'UnknownSetting' });
    expect(await command('PUT', `/listings/${id}/settings`, { settings: ['city', 'city'] }, host)).toMatchObject({
      status: 'ERROR',
      error: 'RepeatedSetting',
    });
    expect((await request('PUT', `/listings/${id}/settings`, { settings: 'city' }, host)).status).toBe(400);
    expect(await viewOf(id, host)).toMatchObject({ settings: [] });
  });

  it('answers the list to anyone, family by family, in French when asked', async () => {
    const response = await fetch(`${api}/listing-settings`, { headers: { 'accept-language': 'fr-FR' } });
    expect(response.status).toBe(200);
    const families = (await response.json()) as {
      family: string;
      label: string;
      settings: { name: string; label: string }[];
    }[];
    expect(families.map(each => each.family)).toEqual(['surroundings', 'view', 'nearby', 'place']);
    expect(families[0]).toMatchObject({ label: 'Cadre' });
    expect(families[0]?.settings).toContainEqual({ name: 'countryside', label: 'Campagne' });
  });
});

describe('PUT /v1/listings/{id}/amenities and /house-rules', () => {
  it('a host declares the amenities, which replace the set before and read in the order of the list', async () => {
    const host = await accountWith('host.amenities@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;

    expect(await viewOf(id, host)).toMatchObject({ amenities: [] });

    expect(
      (await command('PUT', `/listings/${id}/amenities`, { amenities: ['pool', 'wifi', 'air-conditioning'] }, host))
        .status,
    ).toBe('SUCCESS');
    expect(await viewOf(id, host)).toMatchObject({ amenities: ['wifi', 'air-conditioning', 'pool'] });

    expect((await command('PUT', `/listings/${id}/amenities`, { amenities: ['kitchen'] }, host)).status).toBe(
      'SUCCESS',
    );
    expect(await viewOf(id, host)).toMatchObject({ amenities: ['kitchen'] });
  });

  it('refuses an amenity outside the list, one named twice, and a body that is not a list of names', async () => {
    const host = await accountWith('host.amenities.refuse@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;

    expect((await command('PUT', `/listings/${id}/amenities`, { amenities: ['jacuzzi'] }, host)).status).toBe('ERROR');
    expect((await command('PUT', `/listings/${id}/amenities`, { amenities: ['wifi', 'wifi'] }, host)).status).toBe(
      'ERROR',
    );
    expect((await request('PUT', `/listings/${id}/amenities`, { amenities: 'wifi' }, host)).status).toBe(400);
    expect(await viewOf(id, host)).toMatchObject({ amenities: [] });
  });

  it('a host declares the house rules; a time that is not HH:MM is refused, and nobody else may declare them', async () => {
    const host = await accountWith('host.rules@example.com', ['host']);
    const other = await accountWith('other.host.rules@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;
    const rules = { pets: true, smoking: false, events: false, checkInFrom: '14:00', checkOutBefore: '10:30' };

    expect(await viewOf(id, host)).toMatchObject({
      houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
    });

    expect((await command('PUT', `/listings/${id}/house-rules`, rules, host)).status).toBe('SUCCESS');
    expect(await viewOf(id, host)).toMatchObject({ houseRules: rules });

    expect((await command('PUT', `/listings/${id}/house-rules`, { ...rules, checkInFrom: '25:00' }, host)).status).toBe(
      'ERROR',
    );
    expect(
      (await command('PUT', `/listings/${id}/house-rules`, { ...rules, checkOutBefore: 'noon' }, host)).status,
    ).toBe('ERROR');
    expect((await command('PUT', `/listings/${id}/house-rules`, rules, other)).status).toBe('ERROR');
    expect(await viewOf(id, host)).toMatchObject({ houseRules: rules });

    await command('POST', `/listings/${id}/archive`, undefined, host);
    expect((await command('PUT', `/listings/${id}/house-rules`, { ...rules, pets: false }, host)).status).toBe('ERROR');
  });
});

describe('PUT /v1/listings/{id}/location, and a search by an area', () => {
  it('a host places the listing on the map; its location reads back, and is null until it is placed', async () => {
    const host = await accountWith('host.location@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;

    expect(await viewOf(id, host)).toMatchObject({ location: null });

    expect((await command('PUT', `/listings/${id}/location`, { latitude: 38.72, longitude: -9.14 }, host)).status).toBe(
      'SUCCESS',
    );
    expect(await viewOf(id, host)).toMatchObject({ location: { latitude: 38.72, longitude: -9.14, withinMetres: 0 } });
  });

  it('reads the listing’s times in the zone found where it is placed, until its host sets one, which no placing overrides', async () => {
    const host = await accountWith('host.location.zone@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;
    expect(await viewOf(id, host)).toMatchObject({
      timeZone: 'Europe/Paris',
      timeZoneFrom: 'country',
      timeZoneSet: false,
    });

    await command('PUT', `/listings/${id}/location`, { latitude: -21.05, longitude: 55.22 }, host);
    expect(await viewOf(id, host)).toMatchObject({
      timeZone: 'Indian/Reunion',
      timeZoneFrom: 'location',
      timeZoneSet: false,
    });

    await command('PUT', `/listings/${id}/time-zone`, { timeZone: 'Indian/Mauritius' }, host);
    await command('PUT', `/listings/${id}/location`, { latitude: 16.24, longitude: -61.53 }, host);
    expect(await viewOf(id, host)).toMatchObject({
      timeZone: 'Indian/Mauritius',
      timeZoneFrom: 'host',
      timeZoneSet: true,
    });
  });

  it('refuses a latitude out of range as the operation error, a body that is not numbers with 400, and a stranger', async () => {
    const host = await accountWith('host.location.refuse@example.com', ['host']);
    const stranger = await accountWith('stranger.location@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;

    expect((await command('PUT', `/listings/${id}/location`, { latitude: 91, longitude: 0 }, host)).status).toBe(
      'ERROR',
    );
    expect((await command('PUT', `/listings/${id}/location`, { latitude: 0, longitude: 0 }, stranger)).status).toBe(
      'ERROR',
    );
    expect((await request('PUT', `/listings/${id}/location`, { latitude: '38.7', longitude: 0 }, host)).status).toBe(
      400,
    );
    expect(await viewOf(id, host)).toMatchObject({ location: null });
  });

  it('finds the published listings inside an area with no city given, and leaves out the ones outside or not placed', async () => {
    const host = await accountWith('host.area@example.com', ['host']);
    const inside = ((await command('POST', '/listings', { ...flat, title: 'Inside' }, host)).result as { id: string })
      .id;
    const outside = ((await command('POST', '/listings', { ...flat, title: 'Outside' }, host)).result as { id: string })
      .id;
    const unplaced = (
      (await command('POST', '/listings', { ...flat, title: 'Unplaced' }, host)).result as { id: string }
    ).id;
    await command('PUT', `/listings/${inside}/location`, { latitude: 38.75, longitude: -9.15 }, host);
    await command('PUT', `/listings/${outside}/location`, { latitude: 41.15, longitude: -8.61 }, host);
    for (const id of [inside, outside, unplaced]) await command('POST', `/listings/${id}/publish`, undefined, host);

    const found = await request('GET', '/listings?south=38.7&west=-9.2&north=38.8&east=-9.1');
    expect(found.status).toBe(200);
    const ids = ((await found.json()) as { id: string }[]).map(each => each.id);
    expect(ids).toContain(inside);
    expect(ids).not.toContain(outside);
    expect(ids).not.toContain(unplaced);

    const refused = await request('GET', '/listings?south=39&west=-9.2&north=38&east=-9.1');
    expect(refused.status).toBe(400);
    expect((await refused.json()) as { message: string }).toMatchObject({
      message: expect.stringContaining('south'),
    });
  });
  it('finds by region the listings whose address gave a postal code in it, and refuses a region not on the list', async () => {
    const host = await accountWith('host.region@example.com', ['host']);
    const make = async (title: string) =>
      ((await command('POST', '/listings', { ...flat, title }, host)).result as { id: string }).id;
    const brest = await make('Brest');
    const nantes = await make('Nantes');
    const noCode = await make('No postal code');
    expect(
      (
        await command(
          'PUT',
          `/listings/${brest}/location`,
          { latitude: 48.39, longitude: -4.49, postalCode: '29200' },
          host,
        )
      ).status,
    ).toBe('SUCCESS');
    await command(
      'PUT',
      `/listings/${nantes}/location`,
      { latitude: 47.22, longitude: -1.55, postalCode: '44000' },
      host,
    );
    await command('PUT', `/listings/${noCode}/location`, { latitude: 48.11, longitude: -1.68 }, host);
    for (const id of [brest, nantes, noCode]) await command('POST', `/listings/${id}/publish`, undefined, host);

    expect(await viewOf(brest, host)).toMatchObject({ location: { postalCode: '29200', withinMetres: 0 } });
    const found = await request('GET', '/listings?region=FR-BRE');
    expect(found.status).toBe(200);
    const listings = (await found.json()) as { id: string; location: Record<string, unknown> }[];
    const ids = listings.map(each => each.id);
    expect(ids).toContain(brest);
    expect(ids).not.toContain(nantes);
    expect(ids).not.toContain(noCode);
    expect(listings.find(each => each.id === brest)?.location).not.toHaveProperty('postalCode');
    expect(
      ((await (await request('GET', '/listings?region=FR-PDL')).json()) as { id: string }[]).map(e => e.id),
    ).toContain(nantes);
    // A département is a region of its own: Brest's postal code starts with 29, Finistère's number.
    const finistere = ((await (await request('GET', '/listings?region=FR-29')).json()) as { id: string }[]).map(
      e => e.id,
    );
    expect(finistere).toContain(brest);
    expect(finistere).not.toContain(nantes);
    expect(
      ((await (await request('GET', '/listings?region=FR-35')).json()) as { id: string }[]).map(e => e.id),
    ).not.toContain(brest);

    const refused = await request('GET', '/listings?region=Bretagne');
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: 'UnknownRegion',
      message: expect.stringContaining('ISO 3166-2'),
    });
    expect(
      (
        await command(
          'PUT',
          `/listings/${noCode}/location`,
          { latitude: 48.11, longitude: -1.68, postalCode: 'Rennes' },
          host,
        )
      ).status,
    ).toBe('ERROR');
  });

  it('answers each listing a search finds with its place on the map, null for one not placed, so that a map can show it', async () => {
    const host = await accountWith('host.area.location@example.com', ['host']);
    const where = `Mapton ${Date.now()}`;
    const placed = (
      (await command('POST', '/listings', { ...flat, city: where, title: 'Placed' }, host)).result as { id: string }
    ).id;
    const unplaced = (
      (await command('POST', '/listings', { ...flat, city: where, title: 'Not placed' }, host)).result as { id: string }
    ).id;
    await command('PUT', `/listings/${placed}/location`, { latitude: 38.71, longitude: -9.13 }, host);
    for (const id of [placed, unplaced]) await command('POST', `/listings/${id}/publish`, undefined, host);

    const found = await request('GET', `/listings?city=${encodeURIComponent(where)}`);
    expect(found.status).toBe(200);
    const locations = Object.fromEntries(
      ((await found.json()) as { id: string; location: unknown }[]).map(each => [each.id, each.location]),
    );
    expect(locations[unplaced]).toBeNull();
    const answered = locations[placed] as { latitude: number; longitude: number; withinMetres: number };
    expect(answered.withinMetres).toBe(100);
    expect(metresBetween(answered, { latitude: 38.71, longitude: -9.13 })).toBeLessThanOrEqual(100);
  });
});

/** The distance between two points on the Earth's mean radius, in metres (haversine). */
function metresBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(b.latitude - a.latitude);
  const dLng = radians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

describe('A home is placed to within a hundred metres, its host reads it exactly (ADR 115)', () => {
  type Place = { latitude: number; longitude: number; withinMetres: number };
  const set = { latitude: 38.7139, longitude: -9.1394 };

  async function placedHome(host: string, city: string): Promise<string> {
    const id = ((await command('POST', '/listings', { ...flat, city }, host)).result as { id: string }).id;
    await command('PUT', `/listings/${id}/location`, set, host);
    await command('POST', `/listings/${id}/publish`, undefined, host);
    return id;
  }

  it('answers anyone but the host a point moved by at most a hundred metres, the same one every time', async () => {
    const host = await accountWith('host.within.1@example.com', ['host']);
    const traveller = await accountWith('traveller.within.1@example.com', ['traveller']);
    const id = await placedHome(host, `Withinton ${Date.now()}`);

    const byTraveller = (await viewOf(id, traveller)).location as Place;
    const anonymous = (await (await request('GET', `/listings/${id}`)).json()) as { location: Place };
    expect(byTraveller.withinMetres).toBe(100);
    expect(byTraveller).not.toEqual({ ...set, withinMetres: 100 });
    expect(metresBetween(byTraveller, set)).toBeLessThanOrEqual(100);
    expect(anonymous.location).toEqual(byTraveller);
    expect((await viewOf(id, traveller)).location).toEqual(byTraveller);
  });

  it('answers the host the point exactly, on the listing and on GET /listings/mine', async () => {
    const host = await accountWith('host.within.2@example.com', ['host']);
    const id = await placedHome(host, `Exacton ${Date.now()}`);

    expect((await viewOf(id, host)).location).toEqual({ ...set, withinMetres: 0, postalCode: null });
    const mine = (await (await request('GET', '/listings/mine', undefined, host)).json()) as {
      id: string;
      location: Place;
    }[];
    expect(mine.find(each => each.id === id)?.location).toEqual({ ...set, withinMetres: 0, postalCode: null });
  });

  it('answers a manager of its organisation the point exactly, and a stranger moved', async () => {
    const host = await accountWith('host.within.3@example.com', ['host']);
    const manager = await accountWith('manager.within.3@example.com', ['traveller']);
    const stranger = await accountWith('stranger.within.3@example.com', ['traveller']);
    const organisationId = (await command('POST', '/organisations', { name: 'Within' }, host)).result!.id;
    const id = await placedHome(host, `Managerton ${Date.now()}`);
    await command('POST', `/listings/${id}/move-to-organisation`, { organisationId }, host);
    const added = await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'manager.within.3@example.com', role: 'manager' },
      host,
    );
    expect(added.status).toBe('SUCCESS');

    expect((await viewOf(id, manager)).location).toEqual({ ...set, withinMetres: 0, postalCode: null });
    expect(((await viewOf(id, stranger)).location as Place).withinMetres).toBe(100);
  });

  it('answers a search the same moved point as the listing, and finds it by an area around the point its host set', async () => {
    const host = await accountWith('host.within.4@example.com', ['host']);
    const where = `Searchton ${Date.now()}`;
    const id = await placedHome(host, where);
    const read = (await viewOf(id, await accountWith('traveller.within.4@example.com', ['traveller'])))
      .location as Place;

    const byCity = (await (await request('GET', `/listings?city=${encodeURIComponent(where)}`)).json()) as {
      id: string;
      location: Place;
    }[];
    expect(byCity.find(each => each.id === id)?.location).toEqual(read);

    // A box whose edges are a millionth of a degree around the point set: only the point set is inside it.
    const box = `south=${set.latitude - 1e-6}&west=${set.longitude - 1e-6}&north=${set.latitude + 1e-6}&east=${set.longitude + 1e-6}`;
    const byArea = (await (await request('GET', `/listings?city=${encodeURIComponent(where)}&${box}`)).json()) as {
      id: string;
      location: Place;
    }[];
    expect(byArea.map(each => each.id)).toEqual([id]);
    expect(byArea[0].location).toEqual(read);
  });
});

describe('Seasonal prices: POST /v1/listings/{id}/seasonal-prices, its clear, and GET /v1/listings/{id}/prices', () => {
  const nightly = (date: string, nightlyPrice: number) => ({ date, nightlyPrice });

  it('a host sets a season, and anyone who sees the listing reads each night of a range at its price, in date order', async () => {
    const host = await accountWith('host.season@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;
    await command('POST', `/listings/${id}/publish`, undefined, host);

    expect(
      (
        await command(
          'POST',
          `/listings/${id}/seasonal-prices`,
          { from: '2027-08-02', to: '2027-08-04', nightlyPrice: 20000 },
          host,
        )
      ).status,
    ).toBe('SUCCESS');

    const read = await request('GET', `/listings/${id}/prices?from=2027-08-01&to=2027-08-05`);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual([
      nightly('2027-08-01', flat.nightlyPrice),
      nightly('2027-08-02', 20000),
      nightly('2027-08-03', 20000),
      nightly('2027-08-04', flat.nightlyPrice),
    ]);
  });

  it('a later season replaces an earlier one on the nights they share, and a clear gives nights back to the nightly price', async () => {
    const host = await accountWith('host.season.replace@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;
    await command('POST', `/listings/${id}/publish`, undefined, host);
    await command(
      'POST',
      `/listings/${id}/seasonal-prices`,
      { from: '2027-08-01', to: '2027-08-04', nightlyPrice: 20000 },
      host,
    );
    await command(
      'POST',
      `/listings/${id}/seasonal-prices`,
      { from: '2027-08-03', to: '2027-08-05', nightlyPrice: 30000 },
      host,
    );

    expect(await (await request('GET', `/listings/${id}/prices?from=2027-08-01&to=2027-08-05`)).json()).toEqual([
      nightly('2027-08-01', 20000),
      nightly('2027-08-02', 20000),
      nightly('2027-08-03', 30000),
      nightly('2027-08-04', 30000),
    ]);

    expect(
      (await command('POST', `/listings/${id}/seasonal-prices/clear`, { from: '2027-08-02', to: '2027-08-04' }, host))
        .status,
    ).toBe('SUCCESS');
    expect(await (await request('GET', `/listings/${id}/prices?from=2027-08-01&to=2027-08-05`)).json()).toEqual([
      nightly('2027-08-01', 20000),
      nightly('2027-08-02', flat.nightlyPrice),
      nightly('2027-08-03', flat.nightlyPrice),
      nightly('2027-08-04', 30000),
    ]);
  });

  it('only the host sets or clears seasons, and an unpublished listing is read by its host alone', async () => {
    const host = await accountWith('host.season.owner@example.com', ['host']);
    const stranger = await accountWith('stranger.season@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;
    const body = { from: '2027-08-01', to: '2027-08-03', nightlyPrice: 20000 };

    expect((await command('POST', `/listings/${id}/seasonal-prices`, body, stranger)).status).toBe('ERROR');
    expect((await command('POST', `/listings/${id}/seasonal-prices/clear`, body, stranger)).status).toBe('ERROR');
    expect((await request('POST', `/listings/${id}/seasonal-prices`, body)).status).toBe(401);

    const prices = `/listings/${id}/prices?from=2027-08-01&to=2027-08-03`;
    expect((await request('GET', prices, undefined, host)).status).toBe(200);
    expect((await request('GET', prices, undefined, stranger)).status).toBe(404);
    expect((await request('GET', prices)).status).toBe(404);
  });

  it('refuses a season that is not 1 to 365 nights or a price under 100 cents as the operation error, a bad shape with 400, and a range the read refuses with 400', async () => {
    const host = await accountWith('host.season.values@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;
    await command('POST', `/listings/${id}/publish`, undefined, host);

    for (const body of [
      { from: '2027-08-03', to: '2027-08-03', nightlyPrice: 20000 },
      { from: '2027-08-05', to: '2027-08-03', nightlyPrice: 20000 },
      { from: '2027-08-01', to: '2028-08-03', nightlyPrice: 20000 },
      { from: '2027-02-30', to: '2027-03-02', nightlyPrice: 20000 },
      { from: '2027-08-01', to: '2027-08-03', nightlyPrice: 99 },
    ]) {
      expect((await command('POST', `/listings/${id}/seasonal-prices`, body, host)).status).toBe('ERROR');
    }
    expect(
      (await request('POST', `/listings/${id}/seasonal-prices`, { from: '2027-08-01', to: '2027-08-03' }, host)).status,
    ).toBe(400);

    const bad = await request('GET', `/listings/${id}/prices?from=2027-08-03&to=2027-08-03`);
    expect(bad.status).toBe(400);
    expect((await bad.json()) as { message: string }).toMatchObject({ message: expect.stringContaining('nights') });
    expect(await (await request('GET', `/listings/${id}/prices?from=2027-08-01&to=2027-08-03`)).json()).toHaveLength(2);
  });
});

describe('PUT /v1/listings/{id}/discounts, and the discounts GET /v1/listings/{id} reads', () => {
  it('is none until a host sets them; the host sets a weekly and a monthly discount, which read back on the listing', async () => {
    const host = await accountWith('host.discounts@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;
    await command('POST', `/listings/${id}/publish`, undefined, host);

    const before = (await (await request('GET', `/listings/${id}`)).json()) as { discounts: unknown };
    expect(before.discounts).toEqual({ weeklyPercent: 0, monthlyPercent: 0 });

    expect(
      (await command('PUT', `/listings/${id}/discounts`, { weeklyPercent: 10, monthlyPercent: 25 }, host)).status,
    ).toBe('SUCCESS');

    const after = (await (await request('GET', `/listings/${id}`)).json()) as { discounts: unknown };
    expect(after.discounts).toEqual({ weeklyPercent: 10, monthlyPercent: 25 });
  });

  it('refuses a percentage outside 0 to 50 as the operation error, a body that is not whole numbers with 400, and a stranger', async () => {
    const host = await accountWith('host.discounts.values@example.com', ['host']);
    const stranger = await accountWith('stranger.discounts@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;
    await command('POST', `/listings/${id}/publish`, undefined, host);

    for (const body of [
      { weeklyPercent: 51, monthlyPercent: 0 },
      { weeklyPercent: 0, monthlyPercent: -1 },
      { weeklyPercent: 12.5, monthlyPercent: 0 },
    ]) {
      expect((await command('PUT', `/listings/${id}/discounts`, body, host)).status).toBe('ERROR');
    }
    expect(
      (await command('PUT', `/listings/${id}/discounts`, { weeklyPercent: 10, monthlyPercent: 10 }, stranger)).status,
    ).toBe('ERROR');
    expect((await request('PUT', `/listings/${id}/discounts`, { weeklyPercent: 10 }, host)).status).toBe(400);

    const read = (await (await request('GET', `/listings/${id}`)).json()) as { discounts: unknown };
    expect(read.discounts).toEqual({ weeklyPercent: 0, monthlyPercent: 0 });
  });
});

describe('PUT /v1/listings/{id}/booking-window, and the booking window GET /v1/listings/{id} reads', () => {
  it('is no notice and a year ahead until a host sets it; the host sets the notice and the days ahead, which read back on the listing', async () => {
    const host = await accountWith('host.window@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;
    await command('POST', `/listings/${id}/publish`, undefined, host);

    const before = (await (await request('GET', `/listings/${id}`)).json()) as { bookingWindow: unknown };
    expect(before.bookingWindow).toEqual({ minNoticeDays: 0, maxAdvanceDays: 365 });

    expect(
      (await command('PUT', `/listings/${id}/booking-window`, { minNoticeDays: 3, maxAdvanceDays: 90 }, host)).status,
    ).toBe('SUCCESS');

    const after = (await (await request('GET', `/listings/${id}`)).json()) as { bookingWindow: unknown };
    expect(after.bookingWindow).toEqual({ minNoticeDays: 3, maxAdvanceDays: 90 });
  });

  it('refuses a window the domain does not hold as the operation error, a stranger, and a body without both days with 400', async () => {
    const host = await accountWith('host.window.values@example.com', ['host']);
    const stranger = await accountWith('stranger.window@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;
    await command('POST', `/listings/${id}/publish`, undefined, host);

    for (const body of [
      { minNoticeDays: 31, maxAdvanceDays: 365 },
      { minNoticeDays: -1, maxAdvanceDays: 365 },
      { minNoticeDays: 0, maxAdvanceDays: 0 },
      { minNoticeDays: 0, maxAdvanceDays: 731 },
      { minNoticeDays: 1.5, maxAdvanceDays: 365 },
      { minNoticeDays: 30, maxAdvanceDays: 20 },
    ]) {
      expect((await command('PUT', `/listings/${id}/booking-window`, body, host)).status).toBe('ERROR');
    }
    expect(
      (await command('PUT', `/listings/${id}/booking-window`, { minNoticeDays: 1, maxAdvanceDays: 10 }, stranger))
        .status,
    ).toBe('ERROR');
    expect((await request('PUT', `/listings/${id}/booking-window`, { minNoticeDays: 1 }, host)).status).toBe(400);

    const read = (await (await request('GET', `/listings/${id}`)).json()) as { bookingWindow: unknown };
    expect(read.bookingWindow).toEqual({ minNoticeDays: 0, maxAdvanceDays: 365 });
  });
});

describe('PUT /v1/listings/{id}/arrival-days, and the arrival days GET /v1/listings/{id} reads', () => {
  const every = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

  it('takes every day until a host sets them; the host sets the days a stay starts on and ends on, read back in the order of the week', async () => {
    const host = await accountWith('host.arrival@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;
    await command('POST', `/listings/${id}/publish`, undefined, host);

    const before = (await (await request('GET', `/listings/${id}`)).json()) as { arrivalDays: unknown };
    expect(before.arrivalDays).toEqual({ checkInDays: every, checkOutDays: every });

    expect(
      (
        await command(
          'PUT',
          `/listings/${id}/arrival-days`,
          { checkInDays: ['sunday', 'saturday'], checkOutDays: ['saturday'] },
          host,
        )
      ).status,
    ).toBe('SUCCESS');

    const after = (await (await request('GET', `/listings/${id}`)).json()) as { arrivalDays: unknown };
    expect(after.arrivalDays).toEqual({ checkInDays: ['saturday', 'sunday'], checkOutDays: ['saturday'] });
  });

  it('refuses an empty list, a day that is not one of the seven, and a stranger as the operation error, and a body without both lists with 400', async () => {
    const host = await accountWith('host.arrival.values@example.com', ['host']);
    const stranger = await accountWith('stranger.arrival@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;
    await command('POST', `/listings/${id}/publish`, undefined, host);

    for (const body of [
      { checkInDays: [], checkOutDays: ['saturday'] },
      { checkInDays: ['saturday'], checkOutDays: [] },
      { checkInDays: ['funday'], checkOutDays: ['saturday'] },
      { checkInDays: ['saturday'], checkOutDays: ['Saturday'] },
    ]) {
      expect((await command('PUT', `/listings/${id}/arrival-days`, body, host)).status).toBe('ERROR');
    }
    expect(
      (
        await command(
          'PUT',
          `/listings/${id}/arrival-days`,
          { checkInDays: ['monday'], checkOutDays: ['monday'] },
          stranger,
        )
      ).status,
    ).toBe('ERROR');
    expect((await request('PUT', `/listings/${id}/arrival-days`, { checkInDays: ['saturday'] }, host)).status).toBe(
      400,
    );

    const read = (await (await request('GET', `/listings/${id}`)).json()) as { arrivalDays: unknown };
    expect(read.arrivalDays).toEqual({ checkInDays: every, checkOutDays: every });
  });
});
