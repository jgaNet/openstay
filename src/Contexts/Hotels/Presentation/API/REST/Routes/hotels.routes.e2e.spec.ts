import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * Hotels over HTTP (ADR 109, the hotels storm), against a real PostgreSQL: an organisation that declared its trader information opens
 * an establishment, adds room types and their units — ordinary listings, kept out of the search on their own — prices and blocks them by
 * the type, and a traveller searches the types, is allotted free units and quotes and holds each as any listing. Each relationship the
 * feature crosses is held here by name: the thing made upstream through the API, found downstream by the id that very request answered.
 */
const ADMIN = 'hotels-admin@example.com';
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()), adminEmails: ADMIN });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

type Settled = { status: string; result?: Record<string, unknown>; error?: string };

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

const read = async <T>(path: string, token?: string): Promise<{ status: number; body: T }> => {
  const response = await request('GET', path, undefined, token);
  return { status: response.status, body: (await response.json()) as T };
};

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

let accounts = 0;
async function account(roles: string[], email = `hotels-${++accounts}-${Date.now()}@example.com`): Promise<string> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

/** A host who declared its trader information, and an organisation it owns. */
async function trader(): Promise<{ token: string; organisationId: string }> {
  const token = await account(['host']);
  const declared = await command(
    'PUT',
    '/hosts/me/trader',
    { legalName: 'Hotel Azul Lda', registrationNumber: 'PT 509 000 000', address: 'Rua Azul 1, Porto' },
    token,
  );
  expect(declared.status).toBe('SUCCESS');
  const organisationId = (await command('POST', '/organisations', { name: 'Hotel Azul' }, token)).result!.id as string;
  return { token, organisationId };
}

/** A member of the organisation, brought in by its owner with `role` (manager or viewer). */
async function member(owner: string, organisationId: string, role: 'manager' | 'viewer'): Promise<string> {
  const email = `hotels-member-${++accounts}-${Date.now()}@example.com`;
  const token = await account(['host'], email);
  expect((await command('POST', `/organisations/${organisationId}/members`, { email, role }, owner)).status).toBe(
    'SUCCESS',
  );
  return token;
}

let cities = 0;
const city = () => `Hotelton ${++cities} ${Date.now()}`;
const day = (inDays: number) => new Date(Date.now() + inDays * 86_400_000).toISOString().slice(0, 10);

const establishmentBody = (organisationId: string, where: string) => ({
  organisationId,
  name: 'Hotel Azul',
  description: 'A hotel by the river',
  address: 'Rua Azul 1',
  city: where,
  country: 'PT',
  currency: 'EUR',
  receptionHours: { from: '07:00', to: '23:00' },
});

/** A published establishment in `where`, with one room type of `capacity` at `nightlyPrice`, and `units` units. */
async function hotel(
  owner: { token: string; organisationId: string },
  where = city(),
  { units = 3, capacity = 2, nightlyPrice = 9000, publish = true } = {},
): Promise<{ establishmentId: string; roomTypeId: string; unitIds: string[]; city: string }> {
  const opened = await command('POST', '/establishments', establishmentBody(owner.organisationId, where), owner.token);
  expect(opened.status).toBe('SUCCESS');
  const establishmentId = opened.result!.id as string;
  if (publish) {
    expect((await command('POST', `/establishments/${establishmentId}/publish`, undefined, owner.token)).status).toBe(
      'SUCCESS',
    );
  }
  const added = await command(
    'POST',
    `/establishments/${establishmentId}/room-types`,
    { name: 'Double room, river view', description: 'Two guests, a river view', capacity, nightlyPrice },
    owner.token,
  );
  expect(added.status).toBe('SUCCESS');
  const roomTypeId = added.result!.id as string;
  const unitIds = units === 0 ? [] : await addUnits(owner.token, establishmentId, roomTypeId, units);
  return { establishmentId, roomTypeId, unitIds, city: where };
}

async function addUnits(token: string, establishmentId: string, roomTypeId: string, count: number): Promise<string[]> {
  const added = await command(
    'POST',
    `/establishments/${establishmentId}/room-types/${roomTypeId}/units`,
    { count },
    token,
  );
  expect(added.status).toBe('SUCCESS');
  return added.result!.unitIds as string[];
}

/** A host's listing in `where`, drafted, moved into the organisation when one is given, and published: its id. */
async function listing(token: string, where: string, organisationId?: string): Promise<string> {
  const drafted = await command(
    'POST',
    '/listings',
    { title: 'A flat', city: where, capacity: 2, nightlyPrice: 12000, cleaningFee: 0, cancellationPolicy: 'flexible' },
    token,
  );
  const id = drafted.result!.id as string;
  if (organisationId) await command('POST', `/listings/${id}/move-to-organisation`, { organisationId }, token);
  expect((await command('POST', `/listings/${id}/publish`, undefined, token)).status).toBe('SUCCESS');
  return id;
}

type SearchedType = { id: string; freeUnits: number } & Record<string, unknown>;
const searchTypes = (where: string, from: string, to: string, guests?: number) =>
  read<SearchedType[]>(
    `/room-types?city=${encodeURIComponent(where)}&from=${from}&to=${to}${guests ? `&guests=${guests}` : ''}`,
  );
const searchHomes = async (where: string) =>
  (await read<{ id: string }[]>(`/listings?city=${encodeURIComponent(where)}`)).body.map(each => each.id);
type Night = { date: string; units: number; free: number; booked: number; blocked: number };
const occupancy = (token: string, h: { establishmentId: string; roomTypeId: string }, from: string, to: string) =>
  read<Night[]>(
    `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}/occupancy?from=${from}&to=${to}`,
    token,
  );

/** Places the establishment on the map through its route, as `token`: the operation it settled as. */
const locate = (token: string, establishmentId: string, latitude: unknown, longitude: unknown) =>
  command('PUT', `/establishments/${establishmentId}/location`, { latitude, longitude }, token);
/** Where a unit listing is on the map, as Listings answers it to anyone: exactly, within 0 metres (ADR 115). */
const placeOf = async (listingId: string) =>
  (await read<{ location: unknown }>(`/listings/${listingId}`)).body.location;
/** A box of the map no other case places anything in: a random centre, a tenth of a degree around it. */
const somewhere = () => {
  const latitude = Math.round((Math.random() * 120 - 60) * 1000) / 1000;
  const longitude = Math.round((Math.random() * 340 - 170) * 1000) / 1000;
  return {
    point: { latitude, longitude },
    area: { south: latitude - 0.1, west: longitude - 0.1, north: latitude + 0.1, east: longitude + 0.1 },
  };
};

describe('Hotels: establishments and room types', () => {
  it('opens, describes and publishes an establishment, and answers it with its room types and their units', async () => {
    const owner = await trader();
    const where = city();
    const opened = await command(
      'POST',
      '/establishments',
      establishmentBody(owner.organisationId, where),
      owner.token,
    );
    expect(opened.status).toBe('SUCCESS');
    const id = opened.result!.id as string;

    // A draft is not read by anyone but the organisation.
    expect((await read(`/establishments/${id}`)).status).toBe(404);
    expect((await read(`/establishments/${id}`, owner.token)).body).toMatchObject({ id, status: 'draft' });

    const described = await command(
      'PUT',
      `/establishments/${id}`,
      { name: 'Hotel Azul & Spa', description: 'By the river', address: 'Rua Azul 2', receptionHours: null },
      owner.token,
    );
    expect(described).toMatchObject({ status: 'SUCCESS', result: { id } });
    expect((await command('POST', `/establishments/${id}/publish`, undefined, owner.token)).status).toBe('SUCCESS');
    const type = await command(
      'POST',
      `/establishments/${id}/room-types`,
      { name: 'Single room', description: 'One guest', capacity: 1, nightlyPrice: 6000 },
      owner.token,
    );
    await addUnits(owner.token, id, type.result!.id as string, 2);

    const { status, body } = await read(`/establishments/${id}`);
    expect(status).toBe(200);
    expect(body).toEqual({
      id,
      organisationId: owner.organisationId,
      name: 'Hotel Azul & Spa',
      description: 'By the river',
      address: 'Rua Azul 2',
      receptionHours: null,
      city: where,
      country: 'PT',
      currency: 'EUR',
      location: null,
      status: 'published',
      roomTypes: [
        {
          id: type.result!.id,
          name: 'Single room',
          description: 'One guest',
          capacity: 1,
          nightlyPrice: 6000,
          currency: 'EUR',
          units: 2,
          language: null,
          translations: [],
        },
      ],
      language: null,
      translations: [],
    });
  });

  it('refuses by name a value the domain does not allow, and a body of the wrong shape with a 400', async () => {
    const owner = await trader();
    const where = city();
    const refused = async (body: Record<string, unknown>) =>
      (
        await command(
          'POST',
          '/establishments',
          { ...establishmentBody(owner.organisationId, where), ...body },
          owner.token,
        )
      ).error;
    expect(await refused({ name: ' ' })).toBe('InvalidEstablishmentName');
    expect(await refused({ country: 'portugal' })).toBe('InvalidEstablishmentCountry');
    expect(await refused({ currency: 'USD' })).toBe('InvalidCurrency');
    expect(await refused({ receptionHours: { from: '23:00', to: '07:00' } })).toBe('InvalidReceptionHours');
    expect(await refused({ organisationId: 'no-such-organisation' })).toBe('NotFound');
    expect((await request('POST', '/establishments', { name: 'x' }, owner.token)).status).toBe(400);
    expect((await request('POST', '/establishments', establishmentBody(owner.organisationId, where))).status).toBe(401);

    const h = await hotel(owner, where, { units: 0 });
    const path = `/establishments/${h.establishmentId}/room-types`;
    const type = (body: Record<string, unknown>) =>
      command('POST', path, { name: 'Room', description: '', capacity: 2, nightlyPrice: 9000, ...body }, owner.token);
    expect((await type({ capacity: 17 })).error).toBe('InvalidRoomTypeCapacity');
    expect((await type({ nightlyPrice: 99 })).error).toBe('InvalidRoomTypePrice');
    expect((await type({ name: '' })).error).toBe('InvalidRoomTypeName');
    expect((await request('POST', path, { name: 'Room', capacity: 'two' }, owner.token)).status).toBe(400);
    const units = `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}/units`;
    expect((await command('POST', units, { count: 0 }, owner.token)).error).toBe('InvalidUnitCount');
    expect((await command('POST', units, { count: 51 }, owner.token)).error).toBe('InvalidUnitCount');
    expect(
      (await command('POST', `/establishments/${h.establishmentId}/room-types/nope/units`, { count: 1 }, owner.token))
        .error,
    ).toBe('NotFound');
  });

  it('describes a room type and answers it publicly with the listing ids of its units', async () => {
    const owner = await trader();
    const h = await hotel(owner, city(), { units: 2 });
    const path = `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}`;
    expect(
      (await command('PUT', path, { name: 'Twin room', description: 'Two beds', capacity: 2 }, owner.token)).status,
    ).toBe('SUCCESS');

    const { status, body } = await read(path);
    expect(status).toBe(200);
    expect(body).toEqual({
      id: h.roomTypeId,
      establishmentId: h.establishmentId,
      establishmentName: 'Hotel Azul',
      city: h.city,
      country: 'PT',
      location: null,
      name: 'Twin room',
      description: 'Two beds',
      capacity: 2,
      nightlyPrice: 9000,
      currency: 'EUR',
      unitIds: h.unitIds,
      language: null,
      translations: [],
    });
    expect((await read(`/establishments/${h.establishmentId}/room-types/no-such-type`)).status).toBe(404);
  });
});

describe('Hotels: texts in other languages (the hotel-translations storm)', () => {
  const readIn = async <T>(path: string, language: string): Promise<T> =>
    (await (await fetch(`${api}${path}`, { headers: { 'accept-language': language } })).json()) as T;

  /** The listing of a unit as a reader of `language` reads it, once the reactions have written it: polled, at most a few seconds. */
  async function unitIn(listingId: string, language: string, title: string): Promise<Record<string, unknown>> {
    for (let attempt = 0; attempt < 400; attempt++) {
      const view = await readIn<Record<string, unknown>>(`/listings/${listingId}`, language);
      if (view.title === title) return view;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error(`The unit ${listingId} never read ${title} in ${language}`);
  }

  it('translates a type and its establishment for the owner, answers each reader in their language, and every unit follows', async () => {
    const owner = await trader();
    const where = city();
    const opened = await command(
      'POST',
      '/establishments',
      { ...establishmentBody(owner.organisationId, where), description: 'Un hôtel au bord du fleuve', language: 'fr' },
      owner.token,
    );
    const establishmentId = opened.result!.id as string;
    await command('POST', `/establishments/${establishmentId}/publish`, undefined, owner.token);
    const added = await command(
      'POST',
      `/establishments/${establishmentId}/room-types`,
      { name: 'Chambre double', description: 'Vue sur le fleuve', capacity: 2, nightlyPrice: 9000, language: 'fr' },
      owner.token,
    );
    const roomTypeId = added.result!.id as string;
    const [first] = await addUnits(owner.token, establishmentId, roomTypeId, 1);
    const type = `/establishments/${establishmentId}/room-types/${roomTypeId}`;

    expect(
      (await command('PUT', `${type}/translations/en`, { name: 'Double room', description: 'River view' }, owner.token))
        .status,
    ).toBe('SUCCESS');
    expect(
      (
        await command(
          'PUT',
          `/establishments/${establishmentId}/translations/en`,
          { description: 'By the river' },
          owner.token,
        )
      ).status,
    ).toBe('SUCCESS');
    const [second] = await addUnits(owner.token, establishmentId, roomTypeId, 1);

    expect(await readIn(type, 'en-GB,en;q=0.9')).toMatchObject({
      language: 'en',
      name: 'Double room',
      description: 'River view',
      translations: [{ language: 'en', name: 'Double room', description: 'River view' }],
    });
    expect(await readIn(type, 'de')).toMatchObject({ language: 'fr', name: 'Chambre double' });
    expect(await readIn(`/establishments/${establishmentId}`, 'en')).toMatchObject({
      language: 'en',
      description: 'By the river',
      roomTypes: [expect.objectContaining({ language: 'en', name: 'Double room' })],
    });
    const searched = await readIn<SearchedType[]>(
      `/room-types?city=${encodeURIComponent(where)}&from=${day(30)}&to=${day(32)}`,
      'en',
    );
    expect(searched).toEqual([expect.objectContaining({ id: roomTypeId, language: 'en', name: 'Double room' })]);

    // The unit made before the translation is written by the reaction; the one made after is drafted with it.
    for (const unit of [first, second]) {
      expect(await unitIn(unit, 'en', 'Double room')).toMatchObject({
        description: 'River view',
        defaultLanguage: 'fr',
      });
      expect(await unitIn(unit, 'fr', 'Chambre double')).toMatchObject({ description: 'Vue sur le fleuve' });
    }
  });

  it('refuses a language that is not one by name, a viewer, and a body of the wrong shape with a 400', async () => {
    const owner = await trader();
    const h = await hotel(owner, city(), { units: 0 });
    const type = `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}`;
    expect(
      (await command('PUT', `${type}/translations/anglais`, { name: 'Double', description: '' }, owner.token)).error,
    ).toBe('InvalidRoomTypeLanguage');
    expect(
      (await command('PUT', `/establishments/${h.establishmentId}/translations/1x`, { description: '' }, owner.token))
        .error,
    ).toBe('InvalidEstablishmentLanguage');
    const viewer = await member(owner.token, owner.organisationId, 'viewer');
    expect((await command('PUT', `${type}/translations/en`, { name: 'Double', description: '' }, viewer)).error).toBe(
      'NotAnEstablishmentManager',
    );
    expect((await request('PUT', `${type}/translations/en`, { name: 'Double' }, owner.token)).status).toBe(400);
    expect((await request('PUT', `${type}/translations/en`, { name: 'Double', description: '' })).status).toBe(401);
  });
});

describe('Hotels: the place of an establishment (the establishment-location storm)', () => {
  it('places an establishment on the map for its owner or a manager, and answers its point with it and each of its room types', async () => {
    const owner = await trader();
    const manager = await member(owner.token, owner.organisationId, 'manager');
    const viewer = await member(owner.token, owner.organisationId, 'viewer');
    const h = await hotel(owner, city(), { units: 1 });
    const path = `/establishments/${h.establishmentId}/location`;

    const accepted = await request('PUT', path, { latitude: 41.1496, longitude: -8.611 }, manager);
    expect(accepted.status).toBe(202);
    const placed = await settled(((await accepted.json()) as { operationId: string }).operationId, manager);
    expect(placed).toMatchObject({ status: 'SUCCESS', result: { id: h.establishmentId } });

    const point = { latitude: 41.1496, longitude: -8.611 };
    expect((await read(`/establishments/${h.establishmentId}`)).body).toMatchObject({ location: point });
    const mine = await read<{ id: string; location: unknown }[]>('/establishments/mine', viewer);
    expect(mine.body.find(each => each.id === h.establishmentId)?.location).toEqual(point);
    expect((await read(`/establishments/${h.establishmentId}/room-types/${h.roomTypeId}`)).body).toMatchObject({
      location: point,
    });
    expect((await searchTypes(h.city, day(70), day(72))).body).toEqual([
      expect.objectContaining({ id: h.roomTypeId, location: point }),
    ]);

    // Placed again at the same point: nothing changes; elsewhere: the new point.
    expect((await locate(owner.token, h.establishmentId, 41.1496, -8.611)).status).toBe('SUCCESS');
    expect((await locate(owner.token, h.establishmentId, 41.15, -8.62)).status).toBe('SUCCESS');
    expect((await read(`/establishments/${h.establishmentId}`)).body).toMatchObject({
      location: { latitude: 41.15, longitude: -8.62 },
    });
  });

  it('refuses a point out of range by name, a viewer, a body that is not two numbers with 400, and a caller not signed in', async () => {
    const owner = await trader();
    const viewer = await member(owner.token, owner.organisationId, 'viewer');
    const h = await hotel(owner, city(), { units: 0 });
    const path = `/establishments/${h.establishmentId}/location`;

    expect(await locate(owner.token, h.establishmentId, 90.5, 0)).toMatchObject({
      status: 'ERROR',
      error: 'InvalidEstablishmentLocation',
    });
    expect((await locate(owner.token, h.establishmentId, 0, -181)).error).toBe('InvalidEstablishmentLocation');
    expect((await locate(viewer, h.establishmentId, 41, -8)).error).toBe('NotAnEstablishmentManager');
    expect((await locate(owner.token, 'no-such-establishment', 41, -8)).error).toBe('NotFound');
    expect((await request('PUT', path, { latitude: '41', longitude: -8 }, owner.token)).status).toBe(400);
    expect((await request('PUT', path, { latitude: 41 }, owner.token)).status).toBe(400);
    expect((await request('PUT', path, { latitude: 41, longitude: -8 })).status).toBe(401);
    expect((await read(`/establishments/${h.establishmentId}`)).body).toMatchObject({ location: null });
  });

  it('searches the room types of an area, beside or instead of a city, never an establishment with no place', async () => {
    const owner = await trader();
    const { point, area } = somewhere();
    const [from, to] = [day(80), day(82)];
    const inside = await hotel(owner, city(), { units: 1 });
    const elsewhere = await hotel(owner, city(), { units: 1 });
    const unplaced = await hotel(owner, inside.city, { units: 1 });
    await locate(owner.token, inside.establishmentId, point.latitude, point.longitude);
    await locate(owner.token, elsewhere.establishmentId, point.latitude + 1, point.longitude);

    const edges = `south=${area.south}&west=${area.west}&north=${area.north}&east=${area.east}`;
    const byArea = await read<SearchedType[]>(`/room-types?${edges}&from=${from}&to=${to}`);
    expect(byArea.status).toBe(200);
    expect(byArea.body.map(each => each.id)).toEqual([inside.roomTypeId]);
    expect(byArea.body[0]).toMatchObject({ establishmentId: inside.establishmentId, location: point });

    const both = await read<SearchedType[]>(
      `/room-types?city=${encodeURIComponent(inside.city)}&${edges}&from=${from}&to=${to}`,
    );
    expect(both.body.map(each => each.id)).toEqual([inside.roomTypeId]);
    expect((await searchTypes(inside.city, from, to)).body.map(each => each.id).sort()).toEqual(
      [inside.roomTypeId, unplaced.roomTypeId].sort(),
    );
    const otherCity = await read<SearchedType[]>(
      `/room-types?city=${encodeURIComponent(elsewhere.city)}&${edges}&from=${from}&to=${to}`,
    );
    expect(otherCity.body).toEqual([]);

    const refusal = async (query: string) =>
      (await read<{ error: string }>(`/room-types?${query}&from=${from}&to=${to}`)).body.error;
    expect(await refusal('south=1&north=2')).toBe('AreaEdgesPartial');
    expect(await refusal('south=-91&west=0&north=1&east=1')).toBe('InvalidCoordinate');
    expect(await refusal('south=0&west=0&north=1&east=east')).toBe('InvalidCoordinate');
    expect(await refusal('south=2&west=0&north=1&east=1')).toBe('SouthAboveNorth');
    expect(await refusal('south=0&west=2&north=1&east=1')).toBe('WestEastOfEast');
    expect(await refusal('guests=1')).toBe('InvalidRoomTypeSearch');
    expect((await read(`/room-types?south=1&north=2&from=${from}&to=${to}`)).status).toBe(400);
  });
});

describe('Accounts → Hotels', () => {
  it('opens an establishment only for an organisation whose owner declared its trader information, and its owner and managers change it', async () => {
    const host = await account(['host']);
    const organisationId = (await command('POST', '/organisations', { name: 'No trader' }, host)).result!.id as string;
    const refused = await command('POST', '/establishments', establishmentBody(organisationId, city()), host);
    expect(refused).toMatchObject({ status: 'ERROR', error: 'TraderInformationRequired' });

    const owner = await trader();
    const manager = await member(owner.token, owner.organisationId, 'manager');
    const viewer = await member(owner.token, owner.organisationId, 'viewer');
    const stranger = await account(['host']);

    // A manager opens one for the organisation; the establishment is found by the id that very request answered.
    const opened = await command('POST', '/establishments', establishmentBody(owner.organisationId, city()), manager);
    expect(opened.status).toBe('SUCCESS');
    const id = opened.result!.id as string;
    expect((await read(`/establishments/${id}`, viewer)).body).toMatchObject({
      id,
      organisationId: owner.organisationId,
    });
    expect((await read(`/establishments/${id}`, stranger)).status).toBe(404);

    const mine = await read<{ id: string; roomTypes: unknown[] }[]>('/establishments/mine', viewer);
    expect(mine.status).toBe(200);
    expect(mine.body.map(each => each.id)).toContain(id);
    expect((await read<unknown[]>('/establishments/mine', stranger)).body).toEqual([]);
    expect((await read('/establishments/mine')).status).toBe(401);

    const describe = { name: 'Renamed', description: '', address: 'Rua 3' };
    expect((await command('PUT', `/establishments/${id}`, describe, viewer)).error).toBe('NotAnEstablishmentManager');
    expect((await command('PUT', `/establishments/${id}`, describe, stranger)).error).toBe('NotAnEstablishmentManager');
    expect((await command('PUT', `/establishments/${id}`, describe, owner.token)).status).toBe('SUCCESS');
    expect(
      (await command('POST', '/establishments', establishmentBody(owner.organisationId, city()), stranger)).error,
    ).toBe('NotAnEstablishmentManager');
  });
});

describe('Hotels → Listings', () => {
  it('drafts and publishes each unit as a listing on the id AddUnits answered, kept out of the search until it is detached', async () => {
    const owner = await trader();
    const where = city();
    const home = await listing(owner.token, where);
    const h = await hotel(owner, where, { units: 2 });
    expect(h.unitIds).toHaveLength(2);

    for (const unitId of h.unitIds) {
      const unit = await read<Record<string, unknown>>(`/listings/${unitId}`);
      expect(unit.status).toBe(200);
      expect(unit.body).toMatchObject({
        id: unitId,
        title: 'Double room, river view',
        description: 'Two guests, a river view',
        city: where,
        country: 'PT',
        capacity: 2,
        nightlyPrice: 9000,
        currency: 'EUR',
        status: 'published',
        organisationId: owner.organisationId,
      });
    }
    // The home is searched; the units never are, on their own.
    expect(await searchHomes(where)).toEqual([home]);

    const detached = await command(
      'POST',
      `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}/units/${h.unitIds[0]}/detach`,
      undefined,
      owner.token,
    );
    expect(detached).toMatchObject({ status: 'SUCCESS', result: { unitId: h.unitIds[0] } });
    expect((await searchHomes(where)).sort()).toEqual([home, h.unitIds[0]].sort());
    expect(
      (await read<{ unitIds: string[] }>(`/establishments/${h.establishmentId}/room-types/${h.roomTypeId}`)).body
        .unitIds,
    ).toEqual([h.unitIds[1]]);
  });

  it('keeps a listing the organisation attached as a unit out of the search', async () => {
    const owner = await trader();
    const where = city();
    const h = await hotel(owner, where, { units: 0 });
    const flat = await listing(owner.token, where, owner.organisationId);
    expect(await searchHomes(where)).toEqual([flat]);

    const attached = await command(
      'POST',
      `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}/units/attach`,
      { listingId: flat },
      owner.token,
    );
    expect(attached).toMatchObject({ status: 'SUCCESS', result: { unitId: flat } });
    expect(await searchHomes(where)).toEqual([]);
    expect((await read(`/listings/${flat}`)).status).toBe(200);
  });
});

describe('Hotels → Listings: the place of an establishment', () => {
  it('places every unit of a hotel placed after its units, by the ids AddUnits answered, and the units added or attached after it', async () => {
    const owner = await trader();
    const where = city();
    const h = await hotel(owner, where, { units: 2 });
    for (const unitId of h.unitIds) expect(await placeOf(unitId)).toBeNull();

    const porto = { latitude: 41.1496, longitude: -8.611 };
    expect((await locate(owner.token, h.establishmentId, porto.latitude, porto.longitude)).status).toBe('SUCCESS');
    for (const unitId of h.unitIds) expect(await placeOf(unitId)).toEqual({ ...porto, withinMetres: 0 });

    // A unit added and a listing attached after the hotel was placed are placed with it.
    const [later] = await addUnits(owner.token, h.establishmentId, h.roomTypeId, 1);
    expect(await placeOf(later)).toEqual({ ...porto, withinMetres: 0 });
    const flat = await listing(owner.token, where, owner.organisationId);
    expect(await placeOf(flat)).toBeNull();
    const attached = await command(
      'POST',
      `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}/units/attach`,
      { listingId: flat },
      owner.token,
    );
    expect(attached).toMatchObject({ status: 'SUCCESS', result: { unitId: flat } });
    expect(await placeOf(flat)).toEqual({ ...porto, withinMetres: 0 });

    // Moved: every unit of it moves, the later ones too.
    const moved = { latitude: 41.16, longitude: -8.63 };
    expect((await locate(owner.token, h.establishmentId, moved.latitude, moved.longitude)).status).toBe('SUCCESS');
    for (const unitId of [...h.unitIds, later, flat]) {
      expect(await placeOf(unitId)).toEqual({ ...moved, withinMetres: 0 });
    }
  });
});

describe('Hotels → Listings: the words of a room type (the room-type-description storm)', () => {
  it('describes every unit as its type, read by the ids AddUnits answered, keeping what the type does not decide', async () => {
    const owner = await trader();
    const where = city();
    const h = await hotel(owner, where, { units: 2, capacity: 2, nightlyPrice: 9000 });
    const typePath = `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}`;
    const unit = async (unitId: string) => (await read<Record<string, unknown>>(`/listings/${unitId}`)).body;

    // The host of the first unit changes, on the listing's own route, what the type does not decide, and its title.
    const own = {
      title: 'My own title',
      city: where,
      capacity: 2,
      nightlyPrice: 12000,
      cleaningFee: 2500,
      cancellationPolicy: 'strict',
    };
    expect((await command('PUT', `/listings/${h.unitIds[0]}`, own, owner.token)).status).toBe('SUCCESS');
    expect(await unit(h.unitIds[0])).toMatchObject({ title: 'My own title' });
    // The type's page reads the type's words, not the unit's.
    expect((await read(typePath)).body).toMatchObject({ name: 'Double room, river view' });

    const words = { name: 'Family room', description: 'Four guests, a river view', capacity: 4 };
    const described = await command('PUT', typePath, words, owner.token);
    expect(described).toMatchObject({ status: 'SUCCESS', result: { id: h.roomTypeId } });

    expect(await unit(h.unitIds[0])).toMatchObject({
      id: h.unitIds[0],
      title: 'Family room',
      description: 'Four guests, a river view',
      capacity: 4,
      city: where,
      nightlyPrice: 12000,
      cleaningFee: 2500,
      cancellationPolicy: 'strict',
    });
    expect(await unit(h.unitIds[1])).toMatchObject({
      id: h.unitIds[1],
      title: 'Family room',
      description: 'Four guests, a river view',
      capacity: 4,
      city: where,
      nightlyPrice: 9000,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
    });

    // A unit made afterwards takes the type's words, as it did before.
    const [later] = await addUnits(owner.token, h.establishmentId, h.roomTypeId, 1);
    expect(await unit(later)).toMatchObject({
      title: 'Family room',
      description: 'Four guests, a river view',
      capacity: 4,
    });
  });
});

describe('Listings → Hotels', () => {
  it('attaches the listing Listings answered by its id, and refuses one of another organisation or already a unit by name', async () => {
    const owner = await trader();
    const other = await trader();
    const where = city();
    const h = await hotel(owner, where, { units: 0 });
    const attach = (listingId: string, token = owner.token) =>
      command(
        'POST',
        `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}/units/attach`,
        { listingId },
        token,
      );

    const ours = await listing(owner.token, where, owner.organisationId);
    const theirs = await listing(other.token, where, other.organisationId);
    const loose = await listing(owner.token, where);
    expect((await attach(theirs)).error).toBe('ListingNotInOrganisation');
    expect((await attach(loose)).error).toBe('ListingNotInOrganisation');
    expect((await attach('no-such-listing')).error).toBe('NotFound');
    expect((await attach(ours)).status).toBe('SUCCESS');
    expect((await attach(ours)).error).toBe('ListingAlreadyAUnit');
    expect(
      (await read<{ unitIds: string[] }>(`/establishments/${h.establishmentId}/room-types/${h.roomTypeId}`)).body
        .unitIds,
    ).toEqual([ours]);
    expect(
      (
        await command(
          'POST',
          `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}/units/${theirs}/detach`,
          undefined,
          owner.token,
        )
      ).error,
    ).toBe('NotAUnitOfTheType');
  });

  it('opens an establishment only in a country Listings accepts for a listing, refusing any other by name', async () => {
    const owner = await trader();
    const where = city();
    const opened = (country: string) =>
      command('POST', '/establishments', { ...establishmentBody(owner.organisationId, where), country }, owner.token);
    expect(await opened('ZZ')).toMatchObject({ status: 'ERROR', error: 'InvalidEstablishmentCountry' });
    expect(await opened('BR')).toMatchObject({ status: 'ERROR', error: 'InvalidEstablishmentCountry' });
    expect((await read<{ id: string }[]>('/establishments/mine', owner.token)).body).toEqual([]);

    // A country Listings accepts: the establishment is opened, and the units of its types are drafted there.
    const spain = await opened('ES');
    expect(spain.status).toBe('SUCCESS');
    const establishmentId = spain.result!.id as string;
    const type = await command(
      'POST',
      `/establishments/${establishmentId}/room-types`,
      { name: 'Single room', description: '', capacity: 1, nightlyPrice: 6000 },
      owner.token,
    );
    const [unitId] = await addUnits(owner.token, establishmentId, type.result!.id as string, 1);
    expect((await read(`/listings/${unitId}`)).body).toMatchObject({ id: unitId, country: 'ES' });
  });
});

describe('Accounts → Listings', () => {
  it('puts each unit listing in the organisation Accounts answered, hosted by its owner, so that its managers act on it', async () => {
    const owner = await trader();
    const manager = await member(owner.token, owner.organisationId, 'manager');
    const h = await hotel(owner, city(), { units: 1 });
    const unit = await read<{ organisationId: string; hostId: string }>(`/listings/${h.unitIds[0]}`);
    expect(unit.body.organisationId).toBe(owner.organisationId);
    // A manager of the organisation changes the unit listing as the host would.
    expect(
      (await command('PUT', `/listings/${h.unitIds[0]}/stay-limits`, { minNights: 1, maxNights: 30 }, manager)).status,
    ).toBe('SUCCESS');
  });
});

describe('Hotels → Pricing', () => {
  it('prices each unit at the type’s price, found by the unit id AddUnits answered', async () => {
    const owner = await trader();
    const h = await hotel(owner, city(), { units: 2, nightlyPrice: 9000 });
    const priced = await command(
      'PUT',
      `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}/price`,
      { nightlyPrice: 11000 },
      owner.token,
    );
    expect(priced).toMatchObject({ status: 'SUCCESS', result: { id: h.roomTypeId } });

    const [from, to] = [day(10), day(13)];
    for (const unitId of h.unitIds) {
      const prices = await read<{ date: string; nightlyPrice: number }[]>(
        `/listings/${unitId}/prices?from=${from}&to=${to}`,
        owner.token,
      );
      expect(prices.body.map(each => each.nightlyPrice)).toEqual([11000, 11000, 11000]);
    }
    expect(
      (await read<{ nightlyPrice: number }>(`/establishments/${h.establishmentId}/room-types/${h.roomTypeId}`)).body
        .nightlyPrice,
    ).toBe(11000);
    expect(
      (
        await command(
          'PUT',
          `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}/price`,
          { nightlyPrice: 50 },
          owner.token,
        )
      ).error,
    ).toBe('InvalidRoomTypePrice');
  });
});

describe('Listings → Pricing', () => {
  it('quotes a unit, the listing Listings made, at the type’s price', async () => {
    const owner = await trader();
    const traveller = await account(['traveller']);
    const h = await hotel(owner, city(), { units: 1, nightlyPrice: 9000 });
    await command(
      'PUT',
      `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}/price`,
      { nightlyPrice: 10500 },
      owner.token,
    );
    const quoted = await command(
      'POST',
      '/quotes',
      { listingId: h.unitIds[0], checkIn: day(20), checkOut: day(22), guests: 2 },
      traveller,
    );
    expect(quoted.status).toBe('SUCCESS');
    const quote = await read<{ nightlyPrices: { price: number }[]; total: number }>(
      `/quotes/${quoted.result!.id}`,
      traveller,
    );
    expect(quote.body.nightlyPrices.map(each => each.price)).toEqual([10500, 10500]);
  });
});

describe('Accounts → Pricing', () => {
  it('lets a manager of the organisation Accounts answered set the type’s price, which each unit’s prices then answer', async () => {
    const owner = await trader();
    const manager = await member(owner.token, owner.organisationId, 'manager');
    const h = await hotel(owner, city(), { units: 1, publish: false });
    await command(
      'PUT',
      `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}/price`,
      { nightlyPrice: 12500 },
      manager,
    );
    const path = `/listings/${h.unitIds[0]}/prices?from=${day(5)}&to=${day(6)}`;
    expect((await read<{ nightlyPrice: number }[]>(path, manager)).body).toEqual([
      { date: day(5), nightlyPrice: 12500 },
    ]);
  });
});

describe('Hotels → Booking', () => {
  it('blocks the calendars of the units BlockUnits chose, found by the unit ids it answered', async () => {
    const owner = await trader();
    const h = await hotel(owner, city(), { units: 3 });
    const [from, to] = [day(30), day(32)];
    const blocked = await command(
      'POST',
      `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}/block`,
      { count: 2, from, to },
      owner.token,
    );
    expect(blocked).toMatchObject({ status: 'SUCCESS', result: { unitIds: h.unitIds.slice(0, 2), from, to } });

    for (const unitId of h.unitIds.slice(0, 2)) {
      const calendar = await read<{ date: string; available: boolean }[]>(
        `/listings/${unitId}/calendar?from=${from}&to=${to}`,
      );
      expect(calendar.body.map(each => each.available)).toEqual([false, false]);
    }
    expect((await occupancy(owner.token, h, from, to)).body).toEqual([
      { date: from, units: 3, free: 1, booked: 0, blocked: 2 },
      { date: day(31), units: 3, free: 1, booked: 0, blocked: 2 },
    ]);
    // The third unit is the only one free: a second block of two is refused by name.
    const again = await command(
      'POST',
      `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}/block`,
      { count: 2, from, to },
      owner.token,
    );
    expect(again.error).toBe('NotEnoughFreeUnits');
    expect(
      (
        await command(
          'POST',
          `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}/block`,
          { count: 1, from: to, to: from },
          owner.token,
        )
      ).error,
    ).toBe('InvalidNights');
  });
});

describe('Listings → Booking', () => {
  it('never finds a unit listing in the homes’ search, but its type in the room types’ search, until the units are blocked', async () => {
    const owner = await trader();
    const where = city();
    const h = await hotel(owner, where, { units: 1 });
    const [from, to] = [day(40), day(42)];
    expect(await searchHomes(where)).toEqual([]);
    expect((await searchTypes(where, from, to)).body.map(each => [each.id, each.freeUnits])).toEqual([
      [h.roomTypeId, 1],
    ]);

    await command(
      'POST',
      `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}/block`,
      { count: 1, from, to },
      owner.token,
    );
    expect((await searchTypes(where, from, to)).body).toEqual([]);
    expect((await searchTypes(where, to, day(44))).body.map(each => each.id)).toEqual([h.roomTypeId]);
  });
});

describe('Booking → Hotels', () => {
  it('reads a unit held through Booking as booked, and allots only the units its calendar gives', async () => {
    const owner = await trader();
    const holder = await account(['traveller']);
    const h = await hotel(owner, city(), { units: 2 });
    const [from, to] = [day(50), day(52)];

    const held = await command(
      'POST',
      '/holds',
      { listingId: h.unitIds[0], checkIn: from, checkOut: to, guests: 2 },
      holder,
    );
    expect(held.status).toBe('SUCCESS');
    expect((await occupancy(owner.token, h, from, to)).body[0]).toEqual({
      date: from,
      units: 2,
      free: 1,
      booked: 1,
      blocked: 0,
    });

    const traveller = await account(['traveller']);
    const allotted = await command(
      'POST',
      `/room-types/${h.roomTypeId}/allotments`,
      { rooms: 1, from, to, guests: 2 },
      traveller,
    );
    expect(allotted).toMatchObject({ status: 'SUCCESS', result: { unitIds: [h.unitIds[1]] } });
    const two = await command(
      'POST',
      `/room-types/${h.roomTypeId}/allotments`,
      { rooms: 2, from, to, guests: 2 },
      traveller,
    );
    expect(two.error).toBe('NotEnoughFreeUnits');
  });

  it('allots the last unit to two travellers, and Booking refuses the second hold by name', async () => {
    const owner = await trader();
    const h = await hotel(owner, city(), { units: 1 });
    const [from, to] = [day(60), day(63)];
    const first = await account(['traveller']);
    const second = await account(['traveller']);
    const allot = (token: string) =>
      command('POST', `/room-types/${h.roomTypeId}/allotments`, { rooms: 1, from, to, guests: 1 }, token);
    const [a, b] = [await allot(first), await allot(second)];
    expect(a.result!.unitIds).toEqual(h.unitIds);
    expect(b.result!.unitIds).toEqual(h.unitIds);

    const hold = (token: string) =>
      command('POST', '/holds', { listingId: h.unitIds[0], checkIn: from, checkOut: to, guests: 1 }, token);
    expect((await hold(first)).status).toBe('SUCCESS');
    expect((await hold(second)).error).toBe('NightNotBookable');
  });
});

describe('Regulations → Listings', () => {
  it('leaves a unit a draft, out of every search, when its city requires a registration number', async () => {
    const admin = await account(['traveller'], ADMIN);
    const owner = await trader();
    const where = city();
    const rule = await request(
      'PUT',
      `/admin/cities/${encodeURIComponent(where)}/registration`,
      { required: true, pattern: 'AL\\d+' },
      admin,
    );
    expect(rule.status).toBe(200);

    const h = await hotel(owner, where, { units: 1 });
    const unit = await read<{ status: string }>(`/listings/${h.unitIds[0]}`, owner.token);
    expect(unit.body.status).toBe('draft');
    const [from, to] = [day(15), day(16)];
    expect((await searchTypes(where, from, to)).body).toEqual([]);
    expect(await searchHomes(where)).toEqual([]);

    // The host gives the unit its number and publishes it through the listing's own routes: the type is searched.
    await command('PUT', `/listings/${h.unitIds[0]}/registration-number`, { number: 'AL123' }, owner.token);
    expect((await command('POST', `/listings/${h.unitIds[0]}/publish`, undefined, owner.token)).status).toBe('SUCCESS');
    expect((await searchTypes(where, from, to)).body.map(each => each.id)).toEqual([h.roomTypeId]);
    expect(await searchHomes(where)).toEqual([]);
  });
});

describe('Hotels: the search of room types and the allotments', () => {
  it('answers the published types of a city with a free unit, their capacity enough, in the stated shape', async () => {
    const owner = await trader();
    const where = city();
    const h = await hotel(owner, where, { units: 2, capacity: 2, nightlyPrice: 9000 });
    await hotel(owner, where, { units: 1, publish: false });
    const [from, to] = [day(70), day(72)];

    const found = await searchTypes(where.toUpperCase(), from, to, 2);
    expect(found.status).toBe(200);
    expect(found.body).toEqual([
      {
        id: h.roomTypeId,
        establishmentId: h.establishmentId,
        establishmentName: 'Hotel Azul',
        city: where,
        country: 'PT',
        location: null,
        name: 'Double room, river view',
        description: 'Two guests, a river view',
        capacity: 2,
        nightlyPrice: 9000,
        currency: 'EUR',
        freeUnits: 2,
        coverPhotoUrl: null,
        language: null,
      },
    ]);
    expect((await searchTypes(where, from, to, 3)).body).toEqual([]);
    const refused = await read<{ error: string }>(`/room-types?city=&from=${from}&to=${to}`);
    expect(refused).toEqual({ status: 400, body: expect.objectContaining({ error: 'InvalidRoomTypeSearch' }) });
    expect((await read<{ error: string }>(`/room-types?city=x&from=${to}&to=${from}`)).body.error).toBe(
      'InvalidNights',
    );
  });

  it('allots rooms to a signed-in traveller, who alone reads the allotment, and refuses what makes no sense by name', async () => {
    const owner = await trader();
    const traveller = await account(['traveller']);
    const other = await account(['traveller']);
    const h = await hotel(owner, city(), { units: 3, capacity: 2 });
    const [from, to] = [day(80), day(83)];
    const path = `/room-types/${h.roomTypeId}/allotments`;
    expect((await request('POST', path, { rooms: 1, from, to, guests: 1 })).status).toBe(401);
    expect((await request('POST', path, { rooms: 'two', from, to, guests: 1 }, traveller)).status).toBe(400);

    const allotted = await command('POST', path, { rooms: 2, from, to, guests: 3 }, traveller);
    expect(allotted.status).toBe('SUCCESS');
    const id = allotted.result!.id as string;
    expect(allotted.result).toEqual({ id, unitIds: h.unitIds.slice(0, 2) });

    const { status, body } = await read(`/allotments/${id}`, traveller);
    expect(status).toBe(200);
    expect(body).toEqual({
      id,
      roomTypeId: h.roomTypeId,
      establishmentId: h.establishmentId,
      unitIds: h.unitIds.slice(0, 2),
      from,
      to,
      guests: 3,
      allottedAt: expect.any(String),
    });
    expect((await read(`/allotments/${id}`, other)).status).toBe(404);
    expect((await read(`/allotments/${id}`)).status).toBe(401);

    const refused = async (body: Record<string, unknown>) =>
      (await command('POST', path, { rooms: 1, from, to, guests: 1, ...body }, traveller)).error;
    expect(await refused({ rooms: 0 })).toBe('InvalidRoomCount');
    expect(await refused({ rooms: 2, guests: 5 })).toBe('TooManyGuests');
    expect(await refused({ rooms: 2, guests: 1 })).toBe('InvalidGuests');
    expect(await refused({ from: day(-3), to: day(-1) })).toBe('StayInThePast');
    expect(await refused({ rooms: 4, guests: 4 })).toBe('NotEnoughFreeUnits');
    expect(
      (await command('POST', '/room-types/no-such-type/allotments', { rooms: 1, from, to, guests: 1 }, traveller))
        .error,
    ).toBe('NotFound');
  });

  it('answers the occupancy to the organisation only, night by night', async () => {
    const owner = await trader();
    const viewer = await member(owner.token, owner.organisationId, 'viewer');
    const stranger = await account(['host']);
    const h = await hotel(owner, city(), { units: 2 });
    const [from, to] = [day(90), day(91)];
    expect((await occupancy(viewer, h, from, to)).body).toEqual([
      { date: from, units: 2, free: 2, booked: 0, blocked: 0 },
    ]);
    expect((await occupancy(stranger, h, from, to)).status).toBe(403);
    expect(
      (await read(`/establishments/${h.establishmentId}/room-types/${h.roomTypeId}/occupancy?from=${from}&to=${to}`))
        .status,
    ).toBe(401);
  });
});

describe('the establishment index (ADR 136)', () => {
  type Indexed = { id: string; name: string; city: string; country: string; roomTypeIds: string[] };

  it('answers every published establishment with a room type the search could show, and anyone reads it', async () => {
    const owner = await trader();
    const shown = await hotel(owner);
    const empty = await hotel(owner, city(), { units: 0 });
    const unpublished = await hotel(owner, city(), { publish: false });

    const index = await read<Indexed[]>('/establishment-index');
    expect(index.status).toBe(200);
    expect(index.body.find(each => each.id === shown.establishmentId)).toEqual({
      id: shown.establishmentId,
      name: expect.any(String),
      city: shown.city,
      country: 'PT',
      roomTypeIds: [shown.roomTypeId],
    });
    const ids = index.body.map(each => each.id);
    expect(ids).not.toContain(empty.establishmentId);
    expect(ids).not.toContain(unpublished.establishmentId);
  });

  it("leaves out an example's establishment: its owner is a demo account, its rooms cannot be booked", async () => {
    const owner = await trader();
    const example = await hotel(owner);
    const admin = await account(['traveller'], ADMIN);
    const me = await read<{ id: string }>('/accounts/me', owner.token);
    expect((await command('POST', `/admin/accounts/${me.body.id}/mark-as-demo`, undefined, admin)).status).toBe(
      'SUCCESS',
    );

    const index = await read<Indexed[]>('/establishment-index');
    expect(index.body.map(each => each.id)).not.toContain(example.establishmentId);
  });
});
