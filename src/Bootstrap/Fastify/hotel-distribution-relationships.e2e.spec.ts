import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The relationships the hotel-distribution storm crosses (ADR 151), each through the API alone. A thing is made in the upstream context, and
 * its id is kept from the answer to that very request; the downstream context is then read through the API, and the thing is found
 * there by that same id: an account by the id its sign-up answered, a room type, a unit or a listing by the id its creation answered,
 * and a booking by the id the booking answered.
 */
const KEY = 'channex-key-for-the-relationships-e2e';
const password = 'a-long-password';

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ databaseUrl: await createEphemeralUrl(), channexWebhookKey: KEY });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

type Settled = { status: string; result?: unknown; error?: string };

const request = (method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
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

const idOf = (settledCommand: Settled) => (settledCommand.result as { id: string }).id;

/** An account made through the API: the id its sign-up was answered with, checked against who the token says it is. */
let accounts = 0;
async function account(roles: string[]): Promise<{ id: string; token: string }> {
  const email = `relationships-${++accounts}-${Date.now()}@example.com`;
  const accepted = await request('POST', '/accounts', { email, password, roles });
  const id = (await settled(((await accepted.json()) as { operationId: string }).operationId)).result as string;
  const login = await request('POST', '/accounts/login', { email, password });
  const token = ((await login.json()) as { token: string }).token;
  expect(((await read<{ id: string }>('/accounts/me', token)).body as { id: string }).id).toBe(id);
  return { id, token };
}

const day = (inDays: number) => new Date(Date.now() + inDays * 86_400_000).toISOString().slice(0, 10);
let properties = 0;
const property = () => `relationships-prop-${++properties}-${Date.now()}`;

/** A published establishment of `owner`'s organisation, one room type at 90.00 and `units` units, each id as the API answered it. */
async function hotel(owner: { token: string }, units = 2) {
  await command(
    'PUT',
    '/hosts/me/trader',
    { legalName: 'Hotel Azul Lda', registrationNumber: 'PT 509 000 000', address: 'Rua Azul 1, Porto' },
    owner.token,
  );
  const organisationId = idOf(await command('POST', '/organisations', { name: 'Hotel Azul' }, owner.token));
  const establishmentId = idOf(
    await command(
      'POST',
      '/establishments',
      {
        organisationId,
        name: 'Hotel Azul',
        description: 'A hotel by the river',
        address: 'Rua Azul 1',
        city: `Relationton ${Date.now()} ${Math.random()}`,
        country: 'PT',
        currency: 'EUR',
        receptionHours: { from: '07:00', to: '23:00' },
      },
      owner.token,
    ),
  );
  await command('POST', `/establishments/${establishmentId}/publish`, undefined, owner.token);
  const roomTypeId = idOf(
    await command(
      'POST',
      `/establishments/${establishmentId}/room-types`,
      { name: 'Double room', description: 'Two guests', capacity: 2, nightlyPrice: 9000 },
      owner.token,
    ),
  );
  const unitIds = (
    (
      await command(
        'POST',
        `/establishments/${establishmentId}/room-types/${roomTypeId}/units`,
        { count: units },
        owner.token,
      )
    ).result as { unitIds: string[] }
  ).unitIds;
  return { establishmentId, roomTypeId, unitIds };
}

/**
 * The establishment connected to a new property, proven by Channex sending its hotel code (ADR 162), its room type mapped to cm-room and
 * cm-rate: the connection's id, the property and the hotel code.
 */
async function connected(owner: { token: string }, h: Awaited<ReturnType<typeof hotel>>) {
  const propertyId = property();
  const made = await command(
    'POST',
    `/establishments/${h.establishmentId}/channel-connection`,
    { propertyId },
    owner.token,
  );
  const connectionId = idOf(made);
  const hotelCode = (made.result as { hotelCode: string }).hotelCode;
  expect((await pushed(hotelCode, `proof-${connectionId}`, [])).status).toBe(200);
  const mapped = await command(
    'PUT',
    `/channel-connections/${connectionId}/mapping`,
    { mappings: [{ roomTypeId: h.roomTypeId, channelRoomTypeId: 'cm-room', channelRateId: 'cm-rate' }] },
    owner.token,
  );
  expect(mapped.status).toBe('SUCCESS');
  return { connectionId, propertyId, hotelCode };
}

/** A plain listing made through Listings' API, published: the id its creation answered. */
async function listing(token: string): Promise<string> {
  const id = idOf(
    await command(
      'POST',
      '/listings',
      {
        title: 'A flat by the river',
        city: 'Lisbon',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      token,
    ),
  );
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

const pushed = (hotelCode: string, requestId: string, changes: unknown[]) =>
  request(
    'POST',
    '/channel-manager/webhook',
    {
      data: [{ type: 'changes_notification', attributes: { request_id: requestId, hotel_code: hotelCode, changes } }],
    },
    undefined,
    { 'api-key': KEY },
  );

type Night = { date: string; available: boolean; source: string | null; restrictions?: Record<string, unknown> };
const calendar = (listingId: string, from: string, to: string, token: string) =>
  read<Night[]>(`/listings/${listingId}/calendar?from=${from}&to=${to}`, token);
const prices = (listingId: string, from: string, to: string, token: string) =>
  read<{ date: string; nightlyPrice: number }[]>(`/listings/${listingId}/prices?from=${from}&to=${to}`, token);

async function eventually<T>(probe: () => Promise<T>, until: (value: T) => boolean): Promise<T> {
  let value = await probe();
  for (let attempt = 0; attempt < 200 && !until(value); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 20));
    value = await probe();
  }
  return value;
}

describe('Accounts → Distribution', () => {
  it('an owner made through the API, by the id its sign-up answered, connects its establishment; another account is refused', async () => {
    const owner = await account(['host']);
    const h = await hotel(owner, 1);
    const { connectionId, propertyId } = await connected(owner, h);

    const seen = await read<{ id: string; propertyId: string; status: string }>(
      `/establishments/${h.establishmentId}/channel-connection`,
      owner.token,
    );
    expect(seen).toEqual({
      status: 200,
      body: expect.objectContaining({ id: connectionId, propertyId, status: 'connected' }),
    });
    const stranger = await account(['host']);
    expect((await read(`/channel-connections/${connectionId}/activity`, stranger.token)).status).toBe(403);
    expect((await command('POST', `/channel-connections/${connectionId}/pause`, undefined, stranger.token)).error).toBe(
      'NotAnEstablishmentManager',
    );
  });
});

describe('Hotels → Distribution', () => {
  it('a room type made through the API is mapped by the id its creation answered, and found by it on the connection', async () => {
    const owner = await account(['host']);
    const h = await hotel(owner, 1);
    const { connectionId } = await connected(owner, h);

    const seen = await read<{ mappings: { roomTypeId: string }[] }>(
      `/establishments/${h.establishmentId}/channel-connection`,
      owner.token,
    );
    expect(seen.body.mappings).toEqual([
      { roomTypeId: h.roomTypeId, channelRoomTypeId: 'cm-room', channelRateId: 'cm-rate' },
    ]);
    // A room type of another establishment is no room type of this one.
    const other = await hotel(await account(['host']), 1);
    expect(
      (
        await command(
          'PUT',
          `/channel-connections/${connectionId}/mapping`,
          { mappings: [{ roomTypeId: other.roomTypeId, channelRoomTypeId: 'cm-other', channelRateId: 'cm-rate' }] },
          owner.token,
        )
      ).error,
    ).toBe('RoomTypeNotOfEstablishment');
  });
});

describe('Hotels → Pricing', () => {
  it('the units made through the API are priced by the channel’s rate, found by the unit ids AddUnits answered', async () => {
    const owner = await account(['host']);
    const h = await hotel(owner, 2);
    const { hotelCode } = await connected(owner, h);
    const [night, next, after] = [day(60), day(61), day(62)];

    expect(
      (
        await pushed(hotelCode, 'rates-1', [
          {
            restriction_changes: {
              room_type_id: 'cm-room',
              rate_plan_id: 'cm-rate',
              date_from: night,
              date_to: night,
              rates: [{ rate: '130.00', currency: 'EUR', fraction_size: 2 }],
            },
          },
        ])
      ).status,
    ).toBe(200);
    for (const unitId of h.unitIds) {
      const priced = await eventually(
        () => prices(unitId, night, after, owner.token),
        each => each.body[0]?.nightlyPrice === 13000,
      );
      expect(priced.body).toEqual([
        { date: night, nightlyPrice: 13000 },
        { date: next, nightlyPrice: 9000 },
      ]);
    }
  });
});

describe('Booking → Hotels', () => {
  it('a booking made through the API takes its unit’s nights, so the channel closes no other unit for them', async () => {
    const owner = await account(['host']);
    const h = await hotel(owner, 2);
    const { hotelCode } = await connected(owner, h);
    const traveller = await account(['traveller']);
    const [checkIn, last, checkOut, later] = [day(70), day(71), day(72), day(73)];

    const quoteId = idOf(
      await command('POST', '/quotes', { listingId: h.unitIds[0], checkIn, checkOut, guests: 2 }, traveller.token),
    );
    const bookingId = idOf(await command('POST', '/bookings', { quoteId }, traveller.token));
    expect((await read<{ listingId: string }>(`/bookings/${bookingId}`, traveller.token)).body.listingId).toBe(
      h.unitIds[0],
    );
    const occupancy = `/establishments/${h.establishmentId}/room-types/${h.roomTypeId}/occupancy?from=${checkIn}&to=${checkOut}`;
    expect((await read<{ booked: number; free: number }[]>(occupancy, owner.token)).body).toEqual([
      { date: checkIn, units: 2, free: 1, booked: 1, blocked: 0 },
      { date: last, units: 2, free: 1, booked: 1, blocked: 0 },
    ]);

    // One room of two is free on the three nights: the booked unit is the one not free on the first two, the last unit on the third.
    await pushed(hotelCode, 'availability-1', [
      {
        availability_changes: {
          room_type_id: 'cm-room',
          rate_plan_id: 'cm-rate',
          date_from: checkIn,
          date_to: checkOut,
          availability: 1,
        },
      },
    ]);
    const closed = await eventually(
      () => calendar(h.unitIds[1], checkOut, later, owner.token),
      each => each.body[0]?.source === 'channel',
    );
    expect(closed.body).toEqual([{ date: checkOut, available: false, source: 'channel' }]);
    expect((await calendar(h.unitIds[1], checkIn, checkOut, owner.token)).body).toEqual([
      { date: checkIn, available: true, source: null },
      { date: last, available: true, source: null },
    ]);
  });
});

describe('Listings → Booking', () => {
  it('a listing made through the API is restricted by its host by the id its creation answered, and a hold is refused by name', async () => {
    const host = await account(['host']);
    const listingId = await listing(host.token);
    const [arrival, to] = [day(80), day(82)];

    expect(
      (
        await command(
          'PUT',
          `/listings/${listingId}/night-restrictions`,
          { from: arrival, to: day(81), closedToArrival: true },
          host.token,
        )
      ).status,
    ).toBe('SUCCESS');
    expect((await calendar(listingId, arrival, day(81), host.token)).body[0].restrictions).toEqual({
      minNightsFromArrival: null,
      closedToArrival: true,
      closedToDeparture: false,
    });
    const traveller = await account(['traveller']);
    expect(
      (await command('POST', '/holds', { listingId, checkIn: arrival, checkOut: to, guests: 1 }, traveller.token))
        .error,
    ).toBe('ClosedToArrival');
  });
});

describe('Listings → Pricing', () => {
  it('a listing made through the API is priced by its host, found by the id its creation answered', async () => {
    const host = await account(['host']);
    const listingId = await listing(host.token);
    const [night, next] = [day(90), day(91)];

    expect(
      (
        await command(
          'PUT',
          `/listings/${listingId}/prices`,
          { prices: [{ date: night, nightlyPrice: 15000 }] },
          host.token,
        )
      ).status,
    ).toBe('SUCCESS');
    expect((await prices(listingId, night, day(92), host.token)).body).toEqual([
      { date: night, nightlyPrice: 15000 },
      { date: next, nightlyPrice: 10000 },
    ]);
  });
});

describe('Accounts → Pricing', () => {
  it('a host made through the API, by the id its sign-up answered, prices its listing; another account may not', async () => {
    const host = await account(['host']);
    const listingId = await listing(host.token);
    const night = day(95);
    const stranger = await account(['host']);

    expect(
      (
        await command(
          'PUT',
          `/listings/${listingId}/prices`,
          { prices: [{ date: night, nightlyPrice: 5000 }] },
          stranger.token,
        )
      ).status,
    ).toBe('ERROR');
    expect(
      (
        await command(
          'PUT',
          `/listings/${listingId}/prices`,
          { prices: [{ date: night, nightlyPrice: 12000 }] },
          host.token,
        )
      ).status,
    ).toBe('SUCCESS');
    expect((await prices(listingId, night, day(96), host.token)).body).toEqual([{ date: night, nightlyPrice: 12000 }]);
  });
});

describe('Accounts → Booking', () => {
  it('a traveller made through the API books a hotel unit and is found on the booking by the id its sign-up answered', async () => {
    const owner = await account(['host']);
    const h = await hotel(owner, 1);
    const [checkIn, checkOut] = [day(100), day(102)];

    // Its host, made through the API, restricts the unit; another account may not.
    const stranger = await account(['host']);
    expect(
      (
        await command(
          'PUT',
          `/listings/${h.unitIds[0]}/night-restrictions`,
          { from: checkIn, to: checkOut, minNightsFromArrival: 2 },
          stranger.token,
        )
      ).error,
    ).toBe('NotTheListingHost');
    expect(
      (
        await command(
          'PUT',
          `/listings/${h.unitIds[0]}/night-restrictions`,
          { from: checkIn, to: checkOut, minNightsFromArrival: 2 },
          owner.token,
        )
      ).status,
    ).toBe('SUCCESS');

    const traveller = await account(['traveller']);
    const quoteId = idOf(
      await command('POST', '/quotes', { listingId: h.unitIds[0], checkIn, checkOut, guests: 2 }, traveller.token),
    );
    const bookingId = idOf(await command('POST', '/bookings', { quoteId }, traveller.token));
    const seen = await read<{ id: string; travellerId: string; listingId: string }>(
      `/bookings/${bookingId}`,
      traveller.token,
    );
    expect(seen.body).toMatchObject({ id: bookingId, travellerId: traveller.id, listingId: h.unitIds[0] });
  });
});
