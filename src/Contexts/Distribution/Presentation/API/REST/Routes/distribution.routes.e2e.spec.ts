import { createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Distribution over HTTP (ADR 151, the hotel-distribution storm), against a real PostgreSQL: an owner connects an establishment to its
 * property in Channex and maps its room type; what Channex pushes to the webhook, held by the key Akoste configured
 * (CHANNEX_WEBHOOK_KEY), closes units, prices and restricts them through Hotels, Booking and Pricing; a host sets a listing's night
 * restrictions, and a hold that does not meet them is refused by name. With no key configured, the webhook refuses, never a 5xx.
 * A connection is pending until Channex sends the hotel code it was given (ADR 162).
 */
const KEY = 'channex-key-for-the-distribution-e2e';
let app: FastifyApplication;
let api: string;
let databaseUrl: string;
beforeAll(async () => {
  databaseUrl = await createEphemeralUrl();
  app = await createApplication({ channexWebhookKey: KEY, databaseUrl });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

type Settled = { status: string; result?: Record<string, unknown>; error?: string };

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

let accounts = 0;
async function account(
  roles: string[],
  email = `distribution-${++accounts}-${Date.now()}@example.com`,
): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

const day = (inDays: number) => new Date(Date.now() + inDays * 86_400_000).toISOString().slice(0, 10);
let properties = 0;
const property = () => `prop-${++properties}-${Date.now()}`;

/** A host who declared its trader information, its organisation, a published establishment, one room type and `units` units. */
async function hotel(units = 2) {
  const token = await account(['host']);
  await command(
    'PUT',
    '/hosts/me/trader',
    { legalName: 'Hotel Azul Lda', registrationNumber: 'PT 509 000 000', address: 'Rua Azul 1, Porto' },
    token,
  );
  const organisationId = (await command('POST', '/organisations', { name: 'Hotel Azul' }, token)).result!.id as string;
  const opened = await command(
    'POST',
    '/establishments',
    {
      organisationId,
      name: 'Hotel Azul',
      description: 'A hotel by the river',
      address: 'Rua Azul 1',
      city: `Channelton ${Date.now()} ${Math.random()}`,
      country: 'PT',
      currency: 'EUR',
      receptionHours: { from: '07:00', to: '23:00' },
    },
    token,
  );
  const establishmentId = opened.result!.id as string;
  await command('POST', `/establishments/${establishmentId}/publish`, undefined, token);
  const roomTypeId = (
    await command(
      'POST',
      `/establishments/${establishmentId}/room-types`,
      { name: 'Double room', description: 'Two guests', capacity: 2, nightlyPrice: 9000 },
      token,
    )
  ).result!.id as string;
  const unitIds = (
    await command('POST', `/establishments/${establishmentId}/room-types/${roomTypeId}/units`, { count: units }, token)
  ).result!.unitIds as string[];
  return { token, organisationId, establishmentId, roomTypeId, unitIds };
}

/**
 * The hotel connected to `propertyId`, proven by Channex sending the hotel code it was given (ADR 162), and its room type mapped to
 * cm-room and cm-rate: the connection's id and its hotel code.
 */
async function connected(
  h: Awaited<ReturnType<typeof hotel>>,
  propertyId: string,
): Promise<{ connectionId: string; hotelCode: string }> {
  const made = await command(
    'POST',
    `/establishments/${h.establishmentId}/channel-connection`,
    { propertyId },
    h.token,
  );
  expect(made.status).toBe('SUCCESS');
  const connectionId = made.result!.id as string;
  const hotelCode = made.result!.hotelCode as string;
  expect((await webhook(pushed(hotelCode, `proof-${connectionId}`, []))).status).toBe(200);
  const mapped = await command(
    'PUT',
    `/channel-connections/${connectionId}/mapping`,
    { mappings: [{ roomTypeId: h.roomTypeId, channelRoomTypeId: 'cm-room', channelRateId: 'cm-rate' }] },
    h.token,
  );
  expect(mapped.status).toBe('SUCCESS');
  return { connectionId, hotelCode };
}

/** What Channex pushes for a property, by the hotel code entered for it there: each change one of its `changes` items. */
const pushed = (hotelCode: string, requestId: string, changes: unknown[]) => ({
  data: [{ type: 'changes_notification', attributes: { request_id: requestId, hotel_code: hotelCode, changes } }],
});
const webhook = (body: unknown, key: string | null = KEY) =>
  request('POST', '/channel-manager/webhook', body, undefined, key === null ? {} : { 'api-key': key });

type Night = { date: string; available: boolean; source: string | null; restrictions?: Record<string, unknown> };
const calendar = (listingId: string, from: string, to: string, token: string) =>
  read<Night[]>(`/listings/${listingId}/calendar?from=${from}&to=${to}`, token);

async function eventually<T>(probe: () => Promise<T>, until: (value: T) => boolean): Promise<T> {
  let value = await probe();
  for (let attempt = 0; attempt < 200 && !until(value); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 20));
    value = await probe();
  }
  return value;
}

describe('Distribution: the connection', () => {
  it('is connected and mapped by the owner, read by its members, paused, resumed and disconnected, and refused to others', async () => {
    const h = await hotel(1);
    const propertyId = property();
    const { connectionId, hotelCode } = await connected(h, propertyId);

    const read1 = await read<Record<string, unknown>>(
      `/establishments/${h.establishmentId}/channel-connection`,
      h.token,
    );
    expect(read1.status).toBe(200);
    expect(read1.body).toMatchObject({
      id: connectionId,
      establishmentId: h.establishmentId,
      channel: 'channex',
      propertyId,
      status: 'connected',
      mappings: [{ roomTypeId: h.roomTypeId, channelRoomTypeId: 'cm-room', channelRateId: 'cm-rate' }],
      hotelCode,
      hotelCodeExpiresAt: null,
      hotelCodeExpired: false,
    });
    expect((await read(`/establishments/${h.establishmentId}/channel-connection`)).status).toBe(401);
    const stranger = await account(['host']);
    expect((await read(`/establishments/${h.establishmentId}/channel-connection`, stranger)).status).toBe(403);
    expect((await command('POST', `/channel-connections/${connectionId}/pause`, undefined, stranger)).error).toBe(
      'NotAnEstablishmentManager',
    );
    expect((await request('POST', `/channel-connections/${connectionId}/pause`)).status).toBe(401);

    expect((await command('POST', `/channel-connections/${connectionId}/pause`, undefined, h.token)).status).toBe(
      'SUCCESS',
    );
    expect((await command('POST', `/channel-connections/${connectionId}/resume`, undefined, h.token)).status).toBe(
      'SUCCESS',
    );
    expect(
      (await command('POST', `/establishments/${h.establishmentId}/channel-connection`, { propertyId }, h.token)).error,
    ).toBe('ConnectionAlreadyThere');
    // Another establishment naming the same property takes nothing from this one: it is pending on a code of its own (ADR 162).
    const other = await hotel(1);
    expect(
      (
        await command(
          'POST',
          `/establishments/${other.establishmentId}/channel-connection`,
          { propertyId },
          other.token,
        )
      ).status,
    ).toBe('SUCCESS');

    expect((await command('POST', `/channel-connections/${connectionId}/disconnect`, undefined, h.token)).status).toBe(
      'SUCCESS',
    );
    expect(
      (await read<{ status: string }>(`/establishments/${h.establishmentId}/channel-connection`, h.token)).body.status,
    ).toBe('disconnected');
  });
});

describe('Distribution: the webhook', () => {
  it('refuses an update with no key, or another one, by name, and changes nothing', async () => {
    const body = pushed('nobody', 'r-1', []);
    const missing = await webhook(body, null);
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as { error: string }).error).toBe('ChannelUpdateNotSigned');
    const wrong = await webhook(body, 'another-key');
    expect(wrong.status).toBe(400);
    expect(((await wrong.json()) as { error: string }).error).toBe('ChannelUpdateNotSigned');
    const unreadable = await request('POST', '/channel-manager/webhook', undefined, undefined, {
      'api-key': KEY,
      'content-type': 'application/json',
    });
    expect(unreadable.status).toBe(400);
    const accepted = await webhook(body);
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toEqual({ success: true, unique_id: 'r-1' });
  });

  it('closes a unit the channel manager says is not free, which no traveller may then hold, and opens it when disconnected', async () => {
    const h = await hotel(2);
    const propertyId = property();
    const { connectionId, hotelCode } = await connected(h, propertyId);
    const [from, last, to] = [day(30), day(31), day(32)];

    const answered = await webhook(
      pushed(hotelCode, 'r-1', [
        {
          availability_changes: {
            room_type_id: 'cm-room',
            rate_plan_id: 'cm-rate',
            date_from: from,
            date_to: last,
            availability: 1,
          },
        },
      ]),
    );
    expect(answered.status).toBe(200);

    // One room is free of two: the last unit is closed by the channel manager, the first one stays free.
    const closed = await eventually(
      () => calendar(h.unitIds[1], from, to, h.token),
      each => each.body.every(night => night.source === 'channel'),
    );
    expect(closed.body).toEqual([
      { date: from, available: false, source: 'channel' },
      { date: last, available: false, source: 'channel' },
    ]);
    expect((await calendar(h.unitIds[0], from, to, h.token)).body.every(night => night.available)).toBe(true);
    const traveller = await account(['traveller']);
    const hold = await command(
      'POST',
      '/holds',
      { listingId: h.unitIds[1], checkIn: from, checkOut: to, guests: 1 },
      traveller,
    );
    expect(hold.status).toBe('ERROR');

    const activity = await read<{ entries: { kind: string; subject: string; nights: number }[] }>(
      `/channel-connections/${connectionId}/activity`,
      h.token,
    );
    expect(activity.body.entries[0]).toMatchObject({ kind: 'received', subject: 'availability', nights: 2 });

    // The same update sent again, and one for a type not mapped, change nothing more.
    await webhook(
      pushed(hotelCode, 'r-1', [
        {
          availability_changes: {
            room_type_id: 'cm-room',
            rate_plan_id: 'cm-rate',
            date_from: from,
            date_to: last,
            availability: 1,
          },
        },
        { availability_changes: { room_type_id: 'unknown', date_from: from, date_to: last, availability: 0 } },
      ]),
    );
    await webhook(
      pushed(hotelCode, 'r-2', [
        { availability_changes: { room_type_id: 'unknown', date_from: from, date_to: last, availability: 0 } },
      ]),
    );
    const later = await read<{ entries: { kind: string; reason: string | null }[] }>(
      `/channel-connections/${connectionId}/activity`,
      h.token,
    );
    expect(later.body.entries[0]).toMatchObject({ kind: 'ignored', reason: 'notMapped' });
    expect((await calendar(h.unitIds[0], from, to, h.token)).body.every(night => night.available)).toBe(true);

    expect((await command('POST', `/channel-connections/${connectionId}/disconnect`, undefined, h.token)).status).toBe(
      'SUCCESS',
    );
    const opened = await eventually(
      () => calendar(h.unitIds[1], from, to, h.token),
      each => each.body.every(night => night.available),
    );
    expect(opened.body.map(night => night.source)).toEqual([null, null]);
  });

  it('restricts the units, and a hold arriving on a night closed to arrival is refused by name', async () => {
    const h = await hotel(1);
    const propertyId = property();
    const { hotelCode } = await connected(h, propertyId);
    const [from, to] = [day(40), day(42)];

    await webhook(
      pushed(hotelCode, 'r-1', [
        {
          restriction_changes: {
            room_type_id: 'cm-room',
            rate_plan_id: 'cm-rate',
            date_from: from,
            date_to: from,
            closed_to_arrival: true,
            rates: [{ rate: '120.00', currency: 'EUR', fraction_size: 2 }],
          },
        },
      ]),
    );
    const restricted = await eventually(
      () => calendar(h.unitIds[0], from, to, h.token),
      each => each.body[0].restrictions !== undefined,
    );
    expect(restricted.body[0].restrictions).toEqual({
      minNightsFromArrival: null,
      closedToArrival: true,
      closedToDeparture: false,
    });

    const traveller = await account(['traveller']);
    const hold = await command(
      'POST',
      '/holds',
      { listingId: h.unitIds[0], checkIn: from, checkOut: to, guests: 1 },
      traveller,
    );
    expect(hold.error).toBe('ClosedToArrival');

    // The rate prices the unit's night, as the hotel would.
    const quoted = async () => {
      const made = await command(
        'POST',
        '/quotes',
        { listingId: h.unitIds[0], checkIn: from, checkOut: to, guests: 1 },
        traveller,
      );
      return (await read<{ nightlyPrices: { price: number }[] }>(`/quotes/${made.result!.id}`, traveller)).body
        .nightlyPrices;
    };
    const priced = await eventually(quoted, nights => nights[0]?.price === 12000);
    expect(priced.map(night => night.price)).toEqual([12000, 9000]);
  });
  it("flags a price far from the room type's own and applies it to nothing (ADR 156)", async () => {
    const h = await hotel(1);
    const propertyId = property();
    const { connectionId, hotelCode } = await connected(h, propertyId);
    const [from, to] = [day(44), day(45)];
    const rate = (requestId: string, amount: string) =>
      webhook(
        pushed(hotelCode, requestId, [
          {
            room_type_id: 'cm-room',
            rate_plan_id: 'cm-rate',
            date_from: from,
            date_to: from,
            rates: [{ rate: amount, currency: 'EUR', fraction_size: 2 }],
          },
        ]),
      );
    expect((await rate('r-1', '0.01')).status).toBe(200);
    expect((await rate('r-2', '90000.00')).status).toBe(200);
    const activity = await eventually(
      () =>
        read<{ entries: { kind: string; reason: string | null }[] }>(
          `/channel-connections/${connectionId}/activity`,
          h.token,
        ),
      each => each.body.entries.filter(entry => entry.reason === 'priceOutOfBounds').length === 2,
    );
    expect(activity.body.entries.filter(entry => entry.reason === 'priceOutOfBounds')).toHaveLength(2);

    const traveller = await account(['traveller']);
    const made = await command(
      'POST',
      '/quotes',
      { listingId: h.unitIds[0], checkIn: from, checkOut: to, guests: 1 },
      traveller,
    );
    const nights = (await read<{ nightlyPrices: { price: number }[] }>(`/quotes/${made.result!.id}`, traveller)).body
      .nightlyPrices;
    expect(nights.map(night => night.price)).toEqual([9000]);
  });
});

describe('Distribution: proving the property is the host’s (ADR 162)', () => {
  type View = {
    status: string;
    hotelCode: string | null;
    hotelCodeExpiresAt: string | null;
    hotelCodeExpired: boolean;
  };
  const connectTo = (h: Awaited<ReturnType<typeof hotel>>, propertyId: string) =>
    command('POST', `/establishments/${h.establishmentId}/channel-connection`, { propertyId }, h.token);
  const closing = (hotelCode: string, requestId: string, from: string) =>
    pushed(hotelCode, requestId, [
      {
        availability_changes: {
          room_type_id: 'cm-room',
          rate_plan_id: 'cm-rate',
          date_from: from,
          date_to: from,
          availability: 0,
        },
      },
    ]);

  it("applies nothing to a connection Channex has not sent the code of, lets the real owner connect beside another's claim, and works once proven", async () => {
    const propertyId = property();
    const [from, to] = [day(60), day(61)];

    // Another host names the property first: their connection is pending, on a code of their own.
    const intruder = await hotel(1);
    const claimed = await connectTo(intruder, propertyId);
    expect(claimed.status).toBe('SUCCESS');
    const intruderCode = claimed.result!.hotelCode as string;

    // The real owner is not blocked: pending too, with another code, answered to them and read by them.
    const h = await hotel(1);
    const made = await connectTo(h, propertyId);
    expect(made.status).toBe('SUCCESS');
    const hotelCode = made.result!.hotelCode as string;
    expect(hotelCode).toMatch(/^[a-z0-9]{32,}$/);
    expect(hotelCode).not.toBe(intruderCode);
    expect(hotelCode).not.toContain(propertyId);
    const connectionId = made.result!.id as string;
    const pending = await read<View>(`/establishments/${h.establishmentId}/channel-connection`, h.token);
    expect(pending.body).toMatchObject({ status: 'pending', hotelCode, hotelCodeExpired: false });
    expect(Date.parse(pending.body.hotelCodeExpiresAt!) - Date.parse(made.result!.hotelCodeExpiresAt as string)).toBe(
      0,
    );
    expect(
      (
        await command(
          'PUT',
          `/channel-connections/${connectionId}/mapping`,
          {
            mappings: [{ roomTypeId: h.roomTypeId, channelRoomTypeId: 'cm-room', channelRateId: 'cm-rate' }],
          },
          h.token,
        )
      ).status,
    ).toBe('SUCCESS');
    expect((await command('POST', `/channel-connections/${connectionId}/pause`, undefined, h.token)).error).toBe(
      'ConnectionPending',
    );

    // What names the property by its id, as anyone could, reaches no connection and applies nothing.
    expect((await webhook(closing(propertyId, 'r-guess', from))).status).toBe(200);
    expect((await read<View>(`/establishments/${h.establishmentId}/channel-connection`, h.token)).body.status).toBe(
      'pending',
    );
    expect((await calendar(h.unitIds[0], from, to, h.token)).body.every(night => night.available)).toBe(true);

    // Channex sends the owner's code: the connection is proven, and what came with it is applied.
    expect((await webhook(closing(hotelCode, 'r-proof', from))).status).toBe(200);
    expect((await read<View>(`/establishments/${h.establishmentId}/channel-connection`, h.token)).body).toMatchObject({
      status: 'connected',
      hotelCode,
      hotelCodeExpiresAt: null,
    });
    const closed = await eventually(
      () => calendar(h.unitIds[0], from, to, h.token),
      each => each.body.every(night => night.source === 'channel'),
    );
    expect(closed.body).toEqual([{ date: from, available: false, source: 'channel' }]);

    // The other claim stays pending, and holds nothing of the owner's.
    expect(
      (await read<View>(`/establishments/${intruder.establishmentId}/channel-connection`, intruder.token)).body.status,
    ).toBe('pending');
    expect((await read(`/establishments/${h.establishmentId}/channel-connection`, intruder.token)).status).toBe(403);
  });

  it('applies nothing with a code past its 48 hours, and is connected again for a new one', async () => {
    const h = await hotel(1);
    const made = await connectTo(h, property());
    const staleCode = made.result!.hotelCode as string;

    // Three days later, on the same database.
    const later = await createApplication({
      channexWebhookKey: KEY,
      databaseUrl,
      clockOffsetDays: 3,
      background: false,
    });
    await later.start(0);
    try {
      const laterApi = `${later.address}/${later.apiPrefix}`;
      const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
        fetch(`${laterApi}${path}`, {
          method,
          headers: {
            ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
            authorization: `Bearer ${h.token}`,
            ...headers,
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
      const view = async () =>
        (await (await call('GET', `/establishments/${h.establishmentId}/channel-connection`)).json()) as View;

      const sent = await call('POST', '/channel-manager/webhook', closing(staleCode, 'r-late', day(60)), {
        'api-key': KEY,
      });
      expect(sent.status).toBe(200);
      expect(await view()).toMatchObject({ status: 'pending', hotelCode: staleCode, hotelCodeExpired: true });
      const activity = (await (await call('GET', `/channel-connections/${made.result!.id}/activity`)).json()) as {
        entries: { kind: string; reason: string | null }[];
      };
      expect(activity.entries[0]).toMatchObject({ kind: 'ignored', reason: 'codeExpired' });

      const accepted = await call('POST', `/establishments/${h.establishmentId}/channel-connection`, {
        propertyId: 'prop-again',
      });
      expect(accepted.status).toBe(202);
      const { operationId } = (await accepted.json()) as { operationId: string };
      // The operation is recorded just after its 202: read too soon it is not found yet (no status), and read again.
      let again: Settled = { status: 'PENDING' };
      for (
        let attempt = 0;
        attempt < 400 && (!again.status || again.status === 'PENDING' || again.status === 'SENT');
        attempt++
      ) {
        await new Promise(resolve => setTimeout(resolve, 5));
        again = (await (await call('GET', `/operations/${operationId}`)).json()) as Settled;
      }
      expect(again.status).toBe('SUCCESS');
      const freshCode = again.result!.hotelCode as string;
      expect(freshCode).not.toBe(staleCode);

      await call('POST', '/channel-manager/webhook', pushed(staleCode, 'r-stale', []), { 'api-key': KEY });
      expect((await view()).status).toBe('pending');
      await call('POST', '/channel-manager/webhook', pushed(freshCode, 'r-fresh', []), { 'api-key': KEY });
      expect(await view()).toMatchObject({ status: 'connected', hotelCode: freshCode, hotelCodeExpired: false });
    } finally {
      await later.stop();
    }
  });
});

describe('Booking: the night restrictions a host sets', () => {
  it('are set by the host, read on the calendar, and refuse a stay too short from its arrival by name', async () => {
    const h = await hotel(1);
    const [from, to] = [day(50), day(51)];
    const set = await command(
      'PUT',
      `/listings/${h.unitIds[0]}/night-restrictions`,
      { from, to, minNightsFromArrival: 3 },
      h.token,
    );
    expect(set.status).toBe('SUCCESS');
    expect((await calendar(h.unitIds[0], from, to, h.token)).body[0].restrictions).toEqual({
      minNightsFromArrival: 3,
      closedToArrival: false,
      closedToDeparture: false,
    });

    const traveller = await account(['traveller']);
    const short = await command(
      'POST',
      '/holds',
      { listingId: h.unitIds[0], checkIn: from, checkOut: day(52), guests: 1 },
      traveller,
    );
    expect(short.error).toBe('StayTooShortFromArrival');

    const stranger = await account(['host']);
    expect(
      (
        await command(
          'PUT',
          `/listings/${h.unitIds[0]}/night-restrictions`,
          { from, to, closedToArrival: true },
          stranger,
        )
      ).error,
    ).toBe('NotTheListingHost');
    expect(
      (
        await command(
          'PUT',
          `/listings/${h.unitIds[0]}/night-restrictions`,
          { from, to, minNightsFromArrival: 0 },
          h.token,
        )
      ).error,
    ).toBe('InvalidNightRestriction');
    expect((await request('PUT', `/listings/${h.unitIds[0]}/night-restrictions`, { from, to })).status).toBe(401);
  });
});

describe('Distribution: no key configured', () => {
  it('refuses every update with 400, never a 5xx', async () => {
    const bare = await createApplication({});
    await bare.start(0);
    try {
      const response = await fetch(`${bare.address}/${bare.apiPrefix}/channel-manager/webhook`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'api-key': KEY },
        body: JSON.stringify(pushed('nobody', 'r-1', [])),
      });
      expect(response.status).toBe(400);
      expect(((await response.json()) as { error: string }).error).toBe('ChannelManagerNotConfigured');
    } finally {
      await bare.stop();
    }
  });
});
