import { Id } from '@Architecture/Domain';

import { ConnectionActor, Permission } from '@Contexts/Distribution/Domain/Actor';

import { ChannelChange, ChannelUpdate } from './ChannelUpdate';
import { Connection, HOTEL_CODE_HOURS } from './Connection';

const AT = new Date('2027-03-01T10:00:00.000Z');
const LATER = new Date('2027-03-01T11:00:00.000Z');
/** No room type's own price to hold a channel's price to. */
const NO_PRICES = new Map<string, never>();
const as = (permission: Permission | null): ConnectionActor => ({ id: new Id('acc-1'), permission });
/** The hotel code Akoste drew for the connection (IHotelCodes), and the one drawn when it is connected again. */
const CODE = 'a'.repeat(40);
const NEW_CODE = 'b'.repeat(40);
const HOUR_MS = 60 * 60 * 1000;
const typeOf = (error: unknown) => (error as { type?: string }).type;
const names = (connection: Connection) => connection.pullDomainEvents().map(each => each.name);

function connected(): Connection {
  const connection = Connection.connect({
    establishment: { id: 'est-1', organisationId: 'org-1' },
    by: as('owner'),
    channel: 'channex',
    propertyId: 'prop-1',
    hotelCode: CODE,
    at: AT,
  }).data as Connection;
  // The channel manager sends the code: the connection is proven (ADR 162).
  connection.receive(update('proof', []), AT, NO_PRICES);
  connection.map(
    as('owner'),
    [{ roomTypeId: 'type-1', channelRoomTypeId: 'cm-room', channelRateId: 'cm-rate' }],
    ['type-1'],
    AT,
  );
  connection.pullDomainEvents();
  return connection;
}

function update(requestId: string, changes: ChannelChange[], sentAt: string | null = null): ChannelUpdate {
  return { requestId, hotelCode: CODE, sentAt, changes };
}

const rooms = (n: number, from = '2027-03-02', to = '2027-03-04'): ChannelChange => ({
  kind: 'availability',
  channelRoomTypeId: 'cm-room',
  from,
  to,
  rooms: n,
});

describe('Connection (the hotel-distribution storm)', () => {
  it('is connected by an owner or a manager of the organisation, by the property id, and never by a viewer', () => {
    const result = Connection.connect({
      establishment: { id: 'est-1', organisationId: 'org-1' },
      by: as('manager'),
      channel: 'channex',
      propertyId: '  prop-1 ',
      hotelCode: CODE,
      at: AT,
    });
    const connection = result.data as Connection;
    expect(connection.propertyId).toBe('prop-1');
    expect(connection.status).toBe('pending');
    expect(connection.hotelCode).toBe(CODE);
    expect(names(connection)).toEqual(['EstablishmentConnectedEvent']);

    const viewer = Connection.connect({
      establishment: { id: 'est-1', organisationId: 'org-1' },
      by: as('viewer'),
      channel: 'channex',
      propertyId: 'prop-1',
      hotelCode: CODE,
      at: AT,
    });
    expect(typeOf(viewer.error)).toBe('NotAnEstablishmentManager');
    const empty = Connection.connect({
      establishment: { id: 'est-1', organisationId: 'org-1' },
      by: as('owner'),
      channel: 'channex',
      propertyId: '',
      hotelCode: CODE,
      at: AT,
    });
    expect(typeOf(empty.error)).toBe('InvalidPropertyId');
  });

  it("maps each of the establishment's room types once, to one room type and rate of the channel manager", () => {
    const connection = connected();
    const other = connection.map(
      as('owner'),
      [{ roomTypeId: 'elsewhere', channelRoomTypeId: 'x', channelRateId: 'y' }],
      ['type-1'],
      AT,
    );
    expect(typeOf(other.error)).toBe('RoomTypeNotOfEstablishment');
    const twice = connection.map(
      as('owner'),
      [
        { roomTypeId: 'type-1', channelRoomTypeId: 'x', channelRateId: 'y' },
        { roomTypeId: 'type-2', channelRoomTypeId: 'x', channelRateId: 'z' },
      ],
      ['type-1', 'type-2'],
      AT,
    );
    expect(typeOf(twice.error)).toBe('InvalidMapping');
    expect(connection.mappingOf('type-1')).toEqual({
      roomTypeId: 'type-1',
      channelRoomTypeId: 'cm-room',
      channelRateId: 'cm-rate',
    });
  });

  it('is paused, resumed and disconnected by its owner; a disconnected one refuses a mapping', () => {
    const connection = connected();
    expect(connection.pause(as('owner'), AT).isSuccess()).toBe(true);
    expect(connection.pause(as('owner'), AT).isSuccess()).toBe(true);
    expect(connection.resume(as('manager'), AT).isSuccess()).toBe(true);
    expect(names(connection)).toEqual(['ConnectionPausedEvent', 'ConnectionResumedEvent']);
    expect(typeOf(connection.pause(as('viewer'), AT).error)).toBe('NotAnEstablishmentManager');

    expect(connection.disconnect(as('owner'), AT).isSuccess()).toBe(true);
    expect(names(connection)).toEqual(['EstablishmentDisconnectedEvent']);
    expect(typeOf(connection.map(as('owner'), [], ['type-1'], AT).error)).toBe('ConnectionDisconnected');
    expect(typeOf(connection.resume(as('owner'), AT).error)).toBe('ConnectionDisconnected');
  });

  it('says the rooms free by room type and night, from today on', () => {
    const connection = connected();
    expect(connection.receive(update('r-1', [rooms(2, '2027-02-27')]), AT, NO_PRICES)).toBe(3);
    const events = connection.pullDomainEvents();
    expect(events.map(each => [each.name, each.payload])).toEqual([
      [
        'ChannelAvailabilityReceivedEvent',
        {
          connectionId: connection._id.value,
          establishmentId: 'est-1',
          roomTypeId: 'type-1',
          nights: [
            { date: '2027-03-01', rooms: 2 },
            { date: '2027-03-02', rooms: 2 },
            { date: '2027-03-03', rooms: 2 },
          ],
          at: AT.toISOString(),
        },
      ],
    ]);
  });

  it('applies an update sent twice once, and one older than the one applied to a night not at all', () => {
    const connection = connected();
    connection.receive(update('r-1', [rooms(1)], '2027-03-01T09:30:00.000Z'), AT, NO_PRICES);
    connection.pullDomainEvents();

    expect(connection.receive(update('r-1', [rooms(1)], '2027-03-01T09:30:00.000Z'), LATER, NO_PRICES)).toBe(0);
    expect(connection.receive(update('r-0', [rooms(3)], '2027-03-01T09:00:00.000Z'), LATER, NO_PRICES)).toBe(0);
    expect(connection.pullDomainEvents()).toEqual([]);
    expect(connection.toSnapshot().activity[0]).toMatchObject({ kind: 'ignored', reason: 'stale' });

    // Only the night not yet applied is said by an older update.
    expect(
      connection.receive(
        update('r-2', [rooms(3, '2027-03-02', '2027-03-05')], '2027-03-01T09:00:00.000Z'),
        LATER,
        NO_PRICES,
      ),
    ).toBe(1);
    expect(connection.pullDomainEvents()[0].payload).toMatchObject({ nights: [{ date: '2027-03-04', rooms: 3 }] });
  });

  it('records a type not mapped, another rate, and anything received while paused on the activity, and applies it to nothing', () => {
    const connection = connected();
    connection.receive(
      update('r-1', [
        { ...rooms(1), channelRoomTypeId: 'unknown' } as ChannelChange,
        {
          kind: 'rates',
          channelRoomTypeId: 'cm-room',
          channelRateId: 'non-refundable',
          from: '2027-03-02',
          to: '2027-03-03',
          price: 9000,
          currency: 'EUR',
        },
      ]),
      AT,
      NO_PRICES,
    );
    connection.pause(as('owner'), AT);
    connection.pullDomainEvents();
    expect(connection.receive(update('r-2', [rooms(1)]), AT, NO_PRICES)).toBe(0);
    expect(connection.pullDomainEvents()).toEqual([]);
    expect(connection.toSnapshot().activity.map(each => [each.kind, each.reason])).toEqual([
      ['ignored', 'paused'],
      ['ignored', 'otherRate'],
      ['ignored', 'notMapped'],
    ]);
  });

  it('says the rates and the restrictions of the rate followed', () => {
    const connection = connected();
    connection.receive(
      update('r-1', [
        {
          kind: 'rates',
          channelRoomTypeId: 'cm-room',
          channelRateId: 'cm-rate',
          from: '2027-03-02',
          to: '2027-03-03',
          price: 9000,
          currency: 'EUR',
        },
        {
          kind: 'restrictions',
          channelRoomTypeId: 'cm-room',
          channelRateId: 'cm-rate',
          from: '2027-03-02',
          to: '2027-03-03',
          minNightsFromArrival: 2,
          closedToArrival: null,
          closedToDeparture: true,
        },
      ]),
      AT,
      NO_PRICES,
    );
    expect(
      connection.pullDomainEvents().map(each => [each.name, (each.payload as { nights: unknown }).nights]),
    ).toEqual([
      ['ChannelRatesReceivedEvent', [{ date: '2027-03-02', price: 9000 }]],
      [
        'ChannelRestrictionsReceivedEvent',
        [{ date: '2027-03-02', minNightsFromArrival: 2, closedToArrival: null, closedToDeparture: true }],
      ],
    ]);
  });

  it('tells a booking once, its change and its cancellation after it, and notes one not told with why', () => {
    const connection = connected();
    const booking = {
      bookingId: 'b-1',
      roomTypeId: 'type-1',
      checkIn: '2027-03-02',
      checkOut: '2027-03-04',
      total: 18000,
      currency: 'EUR',
    };
    expect(connection.awaits('b-1')).toBe(true);
    connection.tellReservation(booking, { told: true }, AT);
    connection.tellReservation(booking, { told: true }, AT);
    expect(connection.awaits('b-1')).toBe(false);

    expect(connection.changes('b-1', { checkIn: '2027-03-02', checkOut: '2027-03-04', total: 18000 })).toBe(false);
    connection.tellChange('b-1', { checkIn: '2027-03-03', checkOut: '2027-03-05', total: 18000 }, { told: true }, AT);
    connection.tellCancellation('b-1', { told: true }, AT);
    connection.tellCancellation('b-1', { told: true }, AT);
    expect(names(connection)).toEqual([
      'ReservationToldEvent',
      'ReservationChangeToldEvent',
      'ReservationCancellationToldEvent',
    ]);

    connection.tellReservation({ ...booking, bookingId: 'b-2' }, { told: false, reason: 'notMapped' }, AT);
    expect(connection.pullDomainEvents()).toEqual([]);
    expect(connection.reservationOf('b-2')).toMatchObject({ status: 'notTold', reason: 'notMapped' });
    expect(connection.cancels('b-2')).toBe(false);
  });

  it('is rebuilt from its snapshot, recording nothing', () => {
    const connection = connected();
    connection.receive(update('r-1', [rooms(1)]), AT, NO_PRICES);
    const rebuilt = Connection.fromSnapshot(connection.toSnapshot());
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    expect(rebuilt.receive(update('r-1', [rooms(1)]), AT, NO_PRICES)).toBe(0);
    expect(() => Connection.fromSnapshot({ ...connection.toSnapshot(), status: 'lost' as never })).toThrow();
  });
  it('keeps the ids of the updates received for seven days: one sent again within them changes nothing, after them it is new (ADR 156)', () => {
    const connection = connected();
    expect(connection.receive(update('r-1', [rooms(1)]), AT, NO_PRICES)).toBe(2);
    const sixDays = new Date(AT.getTime() + 6 * 24 * 3600 * 1000);
    expect(connection.receive(update('r-1', [rooms(2, '2027-03-08', '2027-03-09')]), sixDays, NO_PRICES)).toBe(0);
    const eightDays = new Date(AT.getTime() + 8 * 24 * 3600 * 1000);
    expect(connection.receive(update('r-1', [rooms(2, '2027-03-10', '2027-03-11')]), eightDays, NO_PRICES)).toBe(1);
    expect(connection.toSnapshot().requestIds).toEqual([{ id: 'r-1', at: eightDays.toISOString() }]);
  });

  it('reads the request ids stored before they were dated as received when it was connected', () => {
    const snapshot = { ...connected().toSnapshot(), requestIds: ['r-old'] as never };
    const rebuilt = Connection.fromSnapshot(snapshot);
    expect(rebuilt.toSnapshot().requestIds).toEqual([{ id: 'r-old', at: AT.toISOString() }]);
    expect(rebuilt.receive(update('r-old', [rooms(1)]), AT, NO_PRICES)).toBe(0);
  });

  it("flags a price outside a tenth to ten times the room type's own, and applies the ones within (ADR 156)", () => {
    const connection = connected();
    const prices = new Map([['type-1', { nightlyPrice: 10000, currency: 'EUR' }]]);
    const rate = (price: number, from: string): ChannelChange => ({
      kind: 'rates',
      channelRoomTypeId: 'cm-room',
      channelRateId: 'cm-rate',
      from,
      to: from === '2027-03-02' ? '2027-03-03' : from === '2027-03-03' ? '2027-03-04' : '2027-03-05',
      price,
      currency: 'EUR',
    });
    connection.receive(
      update('r-1', [rate(1, '2027-03-02'), rate(100001, '2027-03-03'), rate(1000, '2027-03-04')]),
      AT,
      prices,
    );
    const events = connection.pullDomainEvents();
    expect(events.map(each => each.name)).toEqual(['ChannelRatesReceivedEvent']);
    expect(JSON.stringify(events[0].payload)).toContain('2027-03-04');
    expect(JSON.stringify(events[0].payload)).not.toContain('2027-03-02');
    const flagged = connection.toSnapshot().activity.filter(each => each.reason === 'priceOutOfBounds');
    expect(flagged).toHaveLength(2);
  });
});

describe('Connection: proving the property is the host’s (ADR 162)', () => {
  function pending(at = AT): Connection {
    const connection = Connection.connect({
      establishment: { id: 'est-1', organisationId: 'org-1' },
      by: as('owner'),
      channel: 'channex',
      propertyId: 'prop-1',
      hotelCode: CODE,
      at,
    }).data as Connection;
    connection.map(
      as('owner'),
      [{ roomTypeId: 'type-1', channelRoomTypeId: 'cm-room', channelRateId: 'cm-rate' }],
      ['type-1'],
      at,
    );
    connection.pullDomainEvents();
    return connection;
  }

  it('is pending until the channel manager sends its code, which proves it and applies what came with it', () => {
    const connection = pending();
    expect(connection.status).toBe('pending');
    expect(connection.hotelCodeExpiresAt?.toISOString()).toBe(
      new Date(AT.getTime() + HOTEL_CODE_HOURS * HOUR_MS).toISOString(),
    );

    expect(connection.receive(update('r-1', [rooms(2)]), LATER, NO_PRICES)).toBe(2);
    expect(connection.status).toBe('connected');
    expect(connection.hotelCodeExpiresAt).toBeNull();
    expect(names(connection)).toEqual(['ConnectionProvenEvent', 'ChannelAvailabilityReceivedEvent']);
    expect(connection.toSnapshot().connectedAt).toBe(LATER.toISOString());
  });

  it('applies nothing past HOTEL_CODE_HOURS: the code proves nothing any more, and stays pending', () => {
    const connection = pending();
    const late = new Date(AT.getTime() + HOTEL_CODE_HOURS * HOUR_MS);
    expect(connection.receive(update('r-1', [rooms(2, '2027-03-04', '2027-03-06')]), late, NO_PRICES)).toBe(0);
    expect(connection.status).toBe('pending');
    expect(names(connection)).toEqual([]);
    expect(connection.toSnapshot().activity[0]).toMatchObject({
      kind: 'ignored',
      subject: 'update',
      reason: 'codeExpired',
    });
  });

  it('is connected again with a new code, pending or disconnected, never while connected or paused', () => {
    const connection = pending();
    expect(connection.reconnect(as('owner'), 'prop-2', NEW_CODE, LATER).isSuccess()).toBe(true);
    expect(connection.hotelCode).toBe(NEW_CODE);
    expect(connection.propertyId).toBe('prop-2');
    expect(connection.status).toBe('pending');
    expect(connection.hotelCodeExpiresAt?.getTime()).toBe(LATER.getTime() + HOTEL_CODE_HOURS * HOUR_MS);

    connection.receive({ requestId: 'r-1', hotelCode: NEW_CODE, sentAt: null, changes: [] }, LATER, NO_PRICES);
    expect(connection.status).toBe('connected');
    expect(typeOf(connection.reconnect(as('owner'), 'prop-2', CODE, LATER).error)).toBe('ConnectionAlreadyThere');
    connection.pause(as('owner'), LATER);
    expect(typeOf(connection.reconnect(as('owner'), 'prop-2', CODE, LATER).error)).toBe('ConnectionAlreadyThere');
    connection.disconnect(as('owner'), LATER);
    expect(connection.reconnect(as('owner'), 'prop-2', CODE, LATER).isSuccess()).toBe(true);
    expect(connection.status).toBe('pending');
  });

  it('is neither paused nor resumed while pending: only the code connects it', () => {
    const connection = pending();
    expect(typeOf(connection.pause(as('owner'), AT).error)).toBe('ConnectionPending');
    expect(typeOf(connection.resume(as('owner'), AT).error)).toBe('ConnectionPending');
    expect(connection.disconnect(as('owner'), AT).isSuccess()).toBe(true);
  });

  it('takes only a code drawn at random, and rebuilds one kept before the codes from its property id', () => {
    expect(() =>
      Connection.connect({
        establishment: { id: 'est-1', organisationId: 'org-1' },
        by: as('owner'),
        channel: 'channex',
        propertyId: 'prop-1',
        hotelCode: 'prop-1',
        at: AT,
      }),
    ).toThrow();
    const kept = Connection.fromSnapshot({ ...pending().toSnapshot(), status: 'connected', hotelCode: 'prop-1' });
    expect(kept.hotelCode).toBe('prop-1');
    expect(() => Connection.fromSnapshot({ ...pending().toSnapshot(), hotelCode: '' })).toThrow();
  });
});
