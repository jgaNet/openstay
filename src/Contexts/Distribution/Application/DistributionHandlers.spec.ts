import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';
import { InMemoryUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork';
import { Id } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';
import {
  BookingCancelledIntegrationEvent,
  BookingConfirmedIntegrationEvent,
  BookingDatesChangedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { ConnectEstablishmentCommandEvent } from '@Contexts/Distribution/Application/Commands/ConnectEstablishment/ConnectEstablishmentCommandEvent';
import { ConnectEstablishmentCommandHandler } from '@Contexts/Distribution/Application/Commands/ConnectEstablishment/ConnectEstablishmentCommandHandler';
import { ReceiveChannelUpdateCommandEvent } from '@Contexts/Distribution/Application/Commands/ReceiveChannelUpdate/ReceiveChannelUpdateCommandEvent';
import { ReceiveChannelUpdateCommandHandler } from '@Contexts/Distribution/Application/Commands/ReceiveChannelUpdate/ReceiveChannelUpdateCommandHandler';
import { BookingCancelledIntegrationEventHandler } from '@Contexts/Distribution/Application/Events/BookingCancelledIntegrationEventHandler';
import { BookingConfirmedIntegrationEventHandler } from '@Contexts/Distribution/Application/Events/BookingConfirmedIntegrationEventHandler';
import { BookingDatesChangedIntegrationEventHandler } from '@Contexts/Distribution/Application/Events/BookingDatesChangedIntegrationEventHandler';
import { ChannelAvailabilityReceivedHandler } from '@Contexts/Distribution/Application/Events/ChannelAvailabilityReceivedHandler';
import { GetChannelConnectionQueryHandler } from '@Contexts/Distribution/Application/Queries/GetChannelConnection/GetChannelConnectionQueryHandler';
import { InMemoryChannelManager } from '@Contexts/Distribution/Infrastructure/InMemoryChannelManager';
import { InMemoryTellingFailures } from '@Contexts/Distribution/Infrastructure/InMemoryTellingFailures';
import { NoChannelManager } from '@Contexts/Distribution/Infrastructure/NoChannelManager';

import { IEstablishmentActors } from '@Contexts/Distribution/Application/Ports/IEstablishmentActors';
import { IRoomTypes } from '@Contexts/Distribution/Application/Ports/IRoomTypes';
import { Permission } from '@Contexts/Distribution/Domain/Actor';
import { Connection } from '@Contexts/Distribution/Domain/Connection/Connection';
import { ConnectionView } from '@Contexts/Distribution/Domain/Connection/ReadModels';
import { InMemoryConnections } from '@Contexts/Distribution/Infrastructure/InMemoryConnections';

const NOW = new Date('2027-03-01T10:00:00.000Z');
/** The hotel code Akoste drew for est-1's connection (ADR 162). */
const CODE = 'c'.repeat(40);
/** Hotel codes drawn one after the other, as RandomHotelCodes would. */
const codes = () => {
  let n = 0;
  return { generate: () => `${++n}`.padStart(40, 'd') };
};

/** A context signed in as `id`, or nobody, that keeps what is published. */
function contextOf(id?: string) {
  const published: { name: string; payload: unknown }[] = [];
  const context = {
    auth: id ? { subjectId: id, role: Role.USER } : {},
    traceId: 'trace-1',
    afterCommit: (callback: () => void) => callback(),
    eventBus: { publish: (event: { name: string; payload: unknown }) => published.push(event) },
  } as unknown as ExecutionContext;
  return { context, published };
}

const typeOf = (error: unknown) => (error as { type?: string }).type;
/** No room type's own price to hold a channel's price to. */
const NO_PRICES = new Map<string, never>();

/** Hotels' facts: establishment est-1 of org-1 with type-1, whose units are unit-1 and unit-2. */
const roomTypes: IRoomTypes = {
  ofEstablishment: async id =>
    id === 'est-1'
      ? {
          establishmentId: 'est-1',
          organisationId: 'org-1',
          roomTypes: [{ id: 'type-1', name: 'Double', nightlyPrice: 10000, currency: 'EUR' }],
        }
      : null,
  typeOfUnit: async listingId =>
    listingId === 'unit-1' || listingId === 'unit-2' ? { roomTypeId: 'type-1', establishmentId: 'est-1' } : null,
};

/** Accounts' facts: the account is `permission` to every organisation. */
const actors = (permission: Permission | null): IEstablishmentActors => ({ permissionIn: async () => permission });

/** A connection of est-1 to Channex's prop-1, proven by its hotel code, type-1 mapped to cm-room and cm-rate, stored. */
async function connectedHotel(): Promise<{ connections: InMemoryConnections; connection: Connection }> {
  const connections = new InMemoryConnections();
  const owner = { id: new Id('owner-1'), permission: 'owner' as const };
  const connection = Connection.connect({
    establishment: { id: 'est-1', organisationId: 'org-1' },
    by: owner,
    channel: 'channex',
    propertyId: 'prop-1',
    hotelCode: CODE,
    at: NOW,
  }).data as Connection;
  connection.receive({ requestId: 'proof', hotelCode: CODE, sentAt: null, changes: [] }, NOW, NO_PRICES);
  connection.map(
    owner,
    [{ roomTypeId: 'type-1', channelRoomTypeId: 'cm-room', channelRateId: 'cm-rate' }],
    ['type-1'],
    NOW,
  );
  connection.pullDomainEvents();
  await connections.save(connection);
  return { connections, connection };
}

const confirmed = (listingId = 'unit-1', bookingId = 'b-1') =>
  BookingConfirmedIntegrationEvent.set({
    bookingId,
    listingId,
    checkIn: '2027-03-02',
    checkOut: '2027-03-04',
    total: 18000,
    currency: 'EUR',
  } as never);

describe('ConnectEstablishment (the hotel-distribution storm)', () => {
  it('connects an establishment as its owner or a manager, once, pending, and answers its hotel code', async () => {
    const { connections } = await connectedHotel();
    const handler = new ConnectEstablishmentCommandHandler(
      connections,
      roomTypes,
      actors('manager'),
      codes(),
      'channex',
      () => NOW,
    );

    const again = await handler.execute(
      ConnectEstablishmentCommandEvent.set({ establishmentId: 'est-1', propertyId: 'prop-2' }),
      contextOf('acc-1').context,
    );
    expect(typeOf(again.error)).toBe('ConnectionAlreadyThere');

    const nobody = await handler.execute(
      ConnectEstablishmentCommandEvent.set({ establishmentId: 'est-1', propertyId: 'prop-2' }),
      contextOf().context,
    );
    expect(nobody.isFailure()).toBe(true);

    const viewer = new ConnectEstablishmentCommandHandler(
      new InMemoryConnections(),
      roomTypes,
      actors('viewer'),
      codes(),
      'channex',
      () => NOW,
    );
    const refused = await viewer.execute(
      ConnectEstablishmentCommandEvent.set({ establishmentId: 'est-1', propertyId: 'prop-1' }),
      contextOf('acc-1').context,
    );
    expect(typeOf(refused.error)).toBe('NotAnEstablishmentManager');

    const fresh = new InMemoryConnections();
    const made = new ConnectEstablishmentCommandHandler(
      fresh,
      roomTypes,
      actors('owner'),
      codes(),
      'channex',
      () => NOW,
    );
    const { context, published } = contextOf('acc-1');
    const result = await made.execute(
      ConnectEstablishmentCommandEvent.set({ establishmentId: 'est-1', propertyId: 'prop-9' }),
      context,
    );
    expect(result.data).toEqual({
      id: expect.any(String),
      hotelCode: '1'.padStart(40, 'd'),
      hotelCodeExpiresAt: '2027-03-03T10:00:00.000Z',
    });
    expect(published.map(each => each.name)).toEqual(['EstablishmentConnectedEvent']);
    expect(JSON.stringify(published)).not.toContain('1'.padStart(40, 'd'));

    // Pending, it is connected again with a new code, and the first proves nothing any more.
    const again2 = await made.execute(
      ConnectEstablishmentCommandEvent.set({ establishmentId: 'est-1', propertyId: 'prop-9' }),
      contextOf('acc-1').context,
    );
    expect((again2.data as { hotelCode: string }).hotelCode).toBe('2'.padStart(40, 'd'));
    expect(await fresh.findByHotelCode('channex', '1'.padStart(40, 'd'))).toBeNull();
  });
});

describe('A property is the host’s who was given its hotel code (ADR 162)', () => {
  it("does not take another establishment's property by naming it: each connection is found by its own code", async () => {
    const { connections, connection } = await connectedHotel();
    const intruder = new ConnectEstablishmentCommandHandler(
      connections,
      {
        ...roomTypes,
        ofEstablishment: async id =>
          id === 'est-2' ? { establishmentId: 'est-2', organisationId: 'org-2', roomTypes: [] } : null,
      },
      actors('owner'),
      codes(),
      'channex',
      () => NOW,
    );
    const claimed = await intruder.execute(
      ConnectEstablishmentCommandEvent.set({ establishmentId: 'est-2', propertyId: 'prop-1' }),
      contextOf('intruder').context,
    );
    expect(claimed.isSuccess()).toBe(true);
    expect((await connections.findByHotelCode('channex', CODE))?._id.value).toBe(connection._id.value);
    expect((await connections.findByEstablishment('est-2'))?.status).toBe('pending');
  });

  it('tells nothing of a pending connection, and is proven by the first update that carries its code', async () => {
    const connections = new InMemoryConnections();
    const owner = { id: new Id('owner-1'), permission: 'owner' as const };
    const pending = Connection.connect({
      establishment: { id: 'est-1', organisationId: 'org-1' },
      by: owner,
      channel: 'channex',
      propertyId: 'prop-1',
      hotelCode: CODE,
      at: NOW,
    }).data as Connection;
    pending.map(
      owner,
      [{ roomTypeId: 'type-1', channelRoomTypeId: 'cm-room', channelRateId: 'cm-rate' }],
      ['type-1'],
      NOW,
    );
    pending.pullDomainEvents();
    await connections.save(pending);

    const channelManager = new InMemoryChannelManager();
    await new BookingConfirmedIntegrationEventHandler(
      connections,
      roomTypes,
      channelManager,
      new InMemoryTellingFailures(),
      () => NOW,
    ).execute(confirmed(), contextOf().context);
    expect(channelManager.told).toEqual([]);
    expect((await connections.findByEstablishment('est-1'))?.reservationOf('b-1')).toMatchObject({
      status: 'notTold',
      reason: 'notProven',
    });

    const received = contextOf();
    await new ReceiveChannelUpdateCommandHandler(connections, () => NOW, roomTypes).execute(
      ReceiveChannelUpdateCommandEvent.set({
        channel: 'channex',
        updates: [{ requestId: 'r-1', hotelCode: CODE, sentAt: null, changes: [] }],
      }),
      received.context,
    );
    expect((await connections.findByEstablishment('est-1'))?.status).toBe('connected');
    expect(received.published.map(each => each.name)).toEqual(['ConnectionProvenEvent']);
  });
});

describe('ReceiveChannelUpdate (the hotel-distribution storm)', () => {
  it('is asked by anyone, and says what it receives by room type and night once', async () => {
    expect(ReceiveChannelUpdateCommandHandler.anonymous).toBe(true);
    const { connections } = await connectedHotel();
    const handler = new ReceiveChannelUpdateCommandHandler(connections, () => NOW, roomTypes);
    const update = ReceiveChannelUpdateCommandEvent.set({
      channel: 'channex',
      updates: [
        {
          requestId: 'r-1',
          hotelCode: CODE,
          sentAt: null,
          changes: [
            { kind: 'availability', channelRoomTypeId: 'cm-room', from: '2027-03-02', to: '2027-03-03', rooms: 0 },
          ],
        },
        { requestId: 'r-2', hotelCode: 'nobody', sentAt: null, changes: [] },
      ],
    });

    const first = contextOf();
    expect((await handler.execute(update, first.context)).data).toEqual({ nights: 1 });
    expect(first.published.map(each => each.name)).toEqual(['ChannelAvailabilityReceivedEvent']);

    const twice = contextOf();
    expect((await handler.execute(update, twice.context)).data).toEqual({ nights: 0 });
    expect(twice.published).toEqual([]);
  });

  it("holds the rates it receives to each room type's own nightly price, read from Hotels", async () => {
    const { connections } = await connectedHotel();
    const handler = new ReceiveChannelUpdateCommandHandler(connections, () => NOW, roomTypes);
    const rate = (requestId: string, price: number) =>
      ReceiveChannelUpdateCommandEvent.set({
        channel: 'channex',
        updates: [
          {
            requestId,
            hotelCode: CODE,
            sentAt: null,
            changes: [
              {
                kind: 'rates',
                channelRoomTypeId: 'cm-room',
                channelRateId: 'cm-rate',
                from: '2027-03-02',
                to: '2027-03-03',
                price,
                currency: 'EUR',
              },
            ],
          },
        ],
      });
    const cent = contextOf();
    expect((await handler.execute(rate('r-1', 1), cent.context)).data).toEqual({ nights: 0 });
    expect(cent.published).toEqual([]);
    const believed = contextOf();
    expect((await handler.execute(rate('r-2', 9000), believed.context)).data).toEqual({ nights: 1 });
    expect(believed.published.map(each => each.name)).toEqual(['ChannelRatesReceivedEvent']);
  });

  it('is published to Hotels as ChannelAvailabilityReceived', async () => {
    const { context, published } = contextOf();
    const { connection } = await connectedHotel();
    connection.receive(
      {
        requestId: 'r-1',
        hotelCode: CODE,
        sentAt: null,
        changes: [
          { kind: 'availability', channelRoomTypeId: 'cm-room', from: '2027-03-02', to: '2027-03-03', rooms: 0 },
        ],
      },
      NOW,
      NO_PRICES,
    );
    const [event] = connection.pullDomainEvents();
    await new ChannelAvailabilityReceivedHandler().execute(event as never, context);
    expect(published.map(each => [each.name, each.payload])).toEqual([
      ['ChannelAvailabilityReceivedIntegrationEvent', event.payload],
    ]);
  });
});

describe('Telling the channel manager (the hotel-distribution storm)', () => {
  it('tells a booking of a connected unit as a reservation of its type, and its cancellation, once', async () => {
    const { connections, connection } = await connectedHotel();
    const channelManager = new InMemoryChannelManager();
    const failures = new InMemoryTellingFailures();
    const handler = new BookingConfirmedIntegrationEventHandler(
      connections,
      roomTypes,
      channelManager,
      failures,
      () => NOW,
    );

    const { context, published } = contextOf();
    expect((await handler.execute(confirmed(), context)).isSuccess()).toBe(true);
    expect((await handler.execute(confirmed(), context)).isSuccess()).toBe(true);
    expect(channelManager.told).toEqual([
      {
        status: 'new',
        hotelCode: CODE,
        bookingId: 'b-1',
        channelRoomTypeId: 'cm-room',
        channelRateId: 'cm-rate',
        checkIn: '2027-03-02',
        checkOut: '2027-03-04',
        total: 18000,
        currency: 'EUR',
      },
    ]);
    expect(published.map(each => each.name)).toEqual(['ReservationToldEvent']);

    const cancelled = new BookingCancelledIntegrationEventHandler(connections, channelManager, failures, () => NOW);
    await cancelled.execute(BookingCancelledIntegrationEvent.set({ bookingId: 'b-1' } as never), context);
    expect(channelManager.told.map(each => each.status)).toEqual(['new', 'cancelled']);
    expect((await connections.findById(connection._id.value))?.reservationOf('b-1')?.status).toBe('cancelled');
  });

  it('tells a change of dates with the new day of departure, and keeps the length told when a fact names none', async () => {
    const { connections } = await connectedHotel();
    const channelManager = new InMemoryChannelManager();
    const failures = new InMemoryTellingFailures();
    const { context } = contextOf();
    await new BookingConfirmedIntegrationEventHandler(
      connections,
      roomTypes,
      channelManager,
      failures,
      () => NOW,
    ).execute(confirmed(), context);
    const changed = new BookingDatesChangedIntegrationEventHandler(connections, channelManager, failures, () => NOW);

    await changed.execute(
      BookingDatesChangedIntegrationEvent.set({
        bookingId: 'b-1',
        checkIn: '2027-03-05',
        checkOut: '2027-03-10',
        touristTax: 0,
        total: 45000,
      }),
      context,
    );
    await changed.execute(
      BookingDatesChangedIntegrationEvent.set({ bookingId: 'b-1', checkIn: '2027-03-12', touristTax: 0, total: 45000 }),
      context,
    );

    expect(channelManager.told.map(each => [each.status, each.checkIn, each.checkOut])).toEqual([
      ['new', '2027-03-02', '2027-03-04'],
      ['modified', '2027-03-05', '2027-03-10'],
      ['modified', '2027-03-12', '2027-03-17'],
    ]);
  });

  it('fails the reaction when the channel manager does not answer, so that the outbox tries it again, and shows it meanwhile', async () => {
    const { connections, connection } = await connectedHotel();
    const channelManager = new InMemoryChannelManager();
    channelManager.failing = 1;
    const failures = new InMemoryTellingFailures();
    let now = NOW;
    const handler = new BookingConfirmedIntegrationEventHandler(
      connections,
      roomTypes,
      channelManager,
      failures,
      () => now,
    );

    const failed = await handler.execute(confirmed(), contextOf().context);
    expect(typeOf(failed.error)).toBe('ChannelManagerDidNotAnswer');
    expect(await failures.of(connection._id.value)).toMatchObject([{ bookingId: 'b-1', subject: 'reservation' }]);
    expect((await connections.findById(connection._id.value))?.awaits('b-1')).toBe(true);

    now = new Date(NOW.getTime() + 60_000);
    expect((await handler.execute(confirmed(), contextOf().context)).isSuccess()).toBe(true);
    expect(channelManager.told).toHaveLength(1);
    expect(await failures.of(connection._id.value)).toEqual([]);
  });

  it('tells a booking whose telling failed again later and later, and not before (ADR 183)', async () => {
    const { connections } = await connectedHotel();
    const channelManager = new InMemoryChannelManager();
    channelManager.failing = 3;
    const failures = new InMemoryTellingFailures();
    let minutes = 0;
    const handler = new BookingConfirmedIntegrationEventHandler(
      connections,
      roomTypes,
      channelManager,
      failures,
      () => new Date(NOW.getTime() + minutes * 60_000),
    );
    const at = async (minute: number) => {
      minutes = minute;
      const result = await handler.execute(confirmed(), contextOf().context);
      return result.isSuccess() ? 'told' : typeOf(result.error);
    };

    expect(await at(0)).toBe('ChannelManagerDidNotAnswer');
    expect(await at(0.5)).toBe('TellingPostponed');
    expect(await at(1)).toBe('ChannelManagerDidNotAnswer');
    expect(await at(5)).toBe('TellingPostponed');
    expect(await at(6)).toBe('ChannelManagerDidNotAnswer');
    expect(await at(35)).toBe('TellingPostponed');
    expect(await at(36)).toBe('told');
    expect(channelManager.told).toHaveLength(1);
  });

  it('gives a booking up three days after its first failed telling, notes it not told and says so (ADR 183)', async () => {
    const { connections, connection } = await connectedHotel();
    const channelManager = new InMemoryChannelManager();
    channelManager.failing = 1000;
    const failures = new InMemoryTellingFailures();
    let now = NOW;
    const handler = new BookingConfirmedIntegrationEventHandler(
      connections,
      roomTypes,
      channelManager,
      failures,
      () => now,
    );

    for (let hour = 0; hour < 72; hour++) {
      now = new Date(NOW.getTime() + hour * 3_600_000);
      expect((await handler.execute(confirmed(), contextOf().context)).isFailure()).toBe(true);
    }
    const tried = channelManager.attempts;

    now = new Date(NOW.getTime() + 72 * 3_600_000);
    const { context, published } = contextOf();
    expect((await handler.execute(confirmed(), context)).isSuccess()).toBe(true);
    expect(channelManager.attempts).toBe(tried);
    expect((await connections.findById(connection._id.value))?.reservationOf('b-1')).toMatchObject({
      status: 'notTold',
      reason: 'gaveUp',
    });
    expect(published.map(each => [each.name, each.payload])).toEqual([
      [
        'TellingGivenUpEvent',
        {
          connectionId: connection._id.value,
          establishmentId: 'est-1',
          organisationId: 'org-1',
          bookingId: 'b-1',
          subject: 'reservation',
          at: now.toISOString(),
        },
      ],
    ]);
    expect(await failures.of(connection._id.value)).toEqual([]);
    expect((await handler.execute(confirmed(), contextOf().context)).isSuccess()).toBe(true);
    expect(channelManager.attempts).toBe(tried);
  });

  it('ignores a booking of a unit no connected establishment has, and notes one it cannot tell', async () => {
    const { connections, connection } = await connectedHotel();
    const channelManager = new InMemoryChannelManager();
    const handler = new BookingConfirmedIntegrationEventHandler(
      connections,
      roomTypes,
      channelManager,
      new InMemoryTellingFailures(),
      () => NOW,
    );
    expect((await handler.execute(confirmed('a-flat'), contextOf().context)).isSuccess()).toBe(true);
    expect(channelManager.told).toEqual([]);

    const unconfigured = new BookingConfirmedIntegrationEventHandler(
      connections,
      roomTypes,
      new NoChannelManager(),
      new InMemoryTellingFailures(),
      () => NOW,
    );
    expect((await unconfigured.execute(confirmed('unit-2', 'b-2'), contextOf().context)).isSuccess()).toBe(true);
    expect((await connections.findById(connection._id.value))?.reservationOf('b-2')).toMatchObject({
      status: 'notTold',
      reason: 'channelManagerNotConfigured',
    });
  });
});

describe('GetChannelConnection: the hotel code is the host’s (ADR 162)', () => {
  const view: ConnectionView = {
    id: 'conn-1',
    establishmentId: 'est-1',
    organisationId: 'org-1',
    channel: 'channex',
    propertyId: 'prop-1',
    status: 'pending',
    connectedAt: NOW.toISOString(),
    mappings: [],
    hotelCode: CODE,
    hotelCodeExpiresAt: '2027-03-03T10:00:00.000Z',
    hotelCodeExpired: false,
  };
  const queries = {
    findByEstablishment: async () => view,
    findById: async () => view,
    activityOf: async () => [],
    notToldOf: async () => [],
  };
  const reading = (permission: Permission, now: Date) =>
    new GetChannelConnectionQueryHandler(queries, actors(permission), () => now).execute(
      { establishmentId: 'est-1' },
      contextOf('acc-1').context,
    );

  it('answers the code to the owner and the managers, never to a viewer, and says when it has expired', async () => {
    expect((await reading('owner', NOW)).data).toMatchObject({ hotelCode: CODE, hotelCodeExpired: false });
    expect((await reading('manager', NOW)).data).toMatchObject({ hotelCode: CODE });
    expect((await reading('viewer', NOW)).data).toMatchObject({ hotelCode: null, status: 'pending' });
    const late = new Date('2027-03-03T10:00:00.000Z');
    expect((await reading('owner', late)).data).toMatchObject({ hotelCodeExpired: true });
  });
});

describe('Telling the channel manager outside the reaction’s transaction (ADR 205)', () => {
  /** The reaction as the bus runs it: handled, in a transaction of its own over a unit of work that says whether one is open. */
  function handled(
    handler: { handle: BookingConfirmedIntegrationEventHandler['handle'] },
    unitOfWork = new InMemoryUnitOfWork([], new InMemoryOutbox()),
    event = confirmed(),
  ) {
    const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => NOW });
    const context = new ExecutionContext({ traceId: 'trace', auth: {}, eventBus: bus, unitOfWork });
    return { unitOfWork, run: () => handler.handle(bus.publish(event, context)) };
  }

  it('tells the channel manager before the transaction opens, and notes what it answered in it', async () => {
    const { connections } = await connectedHotel();
    const unitOfWork = new InMemoryUnitOfWork([], new InMemoryOutbox());
    const during: boolean[] = [];
    const channelManager = new (class extends InMemoryChannelManager {
      override async tell(...args: Parameters<InMemoryChannelManager['tell']>) {
        during.push(unitOfWork.hasActiveTransaction());
        return super.tell(...args);
      }
    })();
    const handler = new BookingConfirmedIntegrationEventHandler(
      connections,
      roomTypes,
      channelManager,
      new InMemoryTellingFailures(),
      () => NOW,
    );
    expect((await handled(handler, unitOfWork).run()).status).toBe('SENT');
    expect(during).toEqual([false]);
    expect((await connections.findByEstablishment('est-1'))!.awaits('b-1')).toBe(false);
  });

  it('notes nothing, and fails for the fact to be tried again, when the connection changed while the channel manager was told', async () => {
    const { connections, connection } = await connectedHotel();
    const owner = { id: new Id('owner-1'), permission: 'owner' as const };
    const channelManager = new (class extends InMemoryChannelManager {
      override async tell(...args: Parameters<InMemoryChannelManager['tell']>) {
        const told = await super.tell(...args);
        // Meanwhile, the owner maps the type to another room of the channel: what was told is not what would be told now.
        const changed = (await connections.findByEstablishment('est-1'))!;
        changed.map(
          owner,
          [{ roomTypeId: 'type-1', channelRoomTypeId: 'cm-other', channelRateId: 'cm-rate' }],
          ['type-1'],
          NOW,
        );
        await connections.save(changed);
        return told;
      }
    })();
    const handler = new BookingConfirmedIntegrationEventHandler(
      connections,
      roomTypes,
      channelManager,
      new InMemoryTellingFailures(),
      () => NOW,
    );

    const operation = await handled(handler).run();

    expect(operation.status).toBe('ERROR');
    expect(typeOf(operation.result?.error)).toBe('ConcurrencyConflict');
    expect((await connections.findByEstablishment('est-1'))!.awaits('b-1')).toBe(true);
    expect(connection.awaits('b-1')).toBe(true);
  });
});
