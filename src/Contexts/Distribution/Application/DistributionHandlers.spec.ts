import { ExecutionContext } from '@Architecture/Application';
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
import { InMemoryChannelManager } from '@Contexts/Distribution/Infrastructure/InMemoryChannelManager';
import { InMemoryTellingFailures } from '@Contexts/Distribution/Infrastructure/InMemoryTellingFailures';
import { NoChannelManager } from '@Contexts/Distribution/Infrastructure/NoChannelManager';

import { IEstablishmentActors } from '@Contexts/Distribution/Application/Ports/IEstablishmentActors';
import { IRoomTypes } from '@Contexts/Distribution/Application/Ports/IRoomTypes';
import { Permission } from '@Contexts/Distribution/Domain/Actor';
import { Connection } from '@Contexts/Distribution/Domain/Connection/Connection';
import { InMemoryConnections } from '@Contexts/Distribution/Infrastructure/InMemoryConnections';

const NOW = new Date('2027-03-01T10:00:00.000Z');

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

/** A connection of est-1 to Channex's prop-1, type-1 mapped to cm-room and cm-rate, stored. */
async function connectedHotel(): Promise<{ connections: InMemoryConnections; connection: Connection }> {
  const connections = new InMemoryConnections();
  const owner = { id: new Id('owner-1'), permission: 'owner' as const };
  const connection = Connection.connect({
    establishment: { id: 'est-1', organisationId: 'org-1' },
    by: owner,
    channel: 'channex',
    propertyId: 'prop-1',
    at: NOW,
  }).data as Connection;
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
  it('connects an establishment as its owner or a manager, once, and refuses a property another establishment holds', async () => {
    const { connections } = await connectedHotel();
    const handler = new ConnectEstablishmentCommandHandler(
      connections,
      roomTypes,
      actors('manager'),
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
      'channex',
      () => NOW,
    );
    const refused = await viewer.execute(
      ConnectEstablishmentCommandEvent.set({ establishmentId: 'est-1', propertyId: 'prop-1' }),
      contextOf('acc-1').context,
    );
    expect(typeOf(refused.error)).toBe('NotAnEstablishmentManager');

    const fresh = new InMemoryConnections();
    const made = new ConnectEstablishmentCommandHandler(fresh, roomTypes, actors('owner'), 'channex', () => NOW);
    const { context, published } = contextOf('acc-1');
    const result = await made.execute(
      ConnectEstablishmentCommandEvent.set({ establishmentId: 'est-1', propertyId: 'prop-9' }),
      context,
    );
    expect(result.isSuccess()).toBe(true);
    expect(published.map(each => each.name)).toEqual(['EstablishmentConnectedEvent']);
  });
});

describe('One live connection per property (ADR 156)', () => {
  it('refuses, at the store, a second establishment saved on a property another connected meanwhile', async () => {
    const { connections } = await connectedHotel();
    const owner = { id: new Id('owner-2'), permission: 'owner' as const };
    const racing = Connection.connect({
      establishment: { id: 'est-2', organisationId: 'org-2' },
      by: owner,
      channel: 'channex',
      propertyId: 'prop-1',
      at: NOW,
    }).data as Connection;
    expect(typeOf((await connections.save(racing)).error)).toBe('PropertyAlreadyConnected');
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
          propertyId: 'prop-1',
          sentAt: null,
          changes: [
            { kind: 'availability', channelRoomTypeId: 'cm-room', from: '2027-03-02', to: '2027-03-03', rooms: 0 },
          ],
        },
        { requestId: 'r-2', propertyId: 'nobody', sentAt: null, changes: [] },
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
            propertyId: 'prop-1',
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
        propertyId: 'prop-1',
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
        propertyId: 'prop-1',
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
    const handler = new BookingConfirmedIntegrationEventHandler(
      connections,
      roomTypes,
      channelManager,
      failures,
      () => NOW,
    );

    const failed = await handler.execute(confirmed(), contextOf().context);
    expect(typeOf(failed.error)).toBe('ChannelManagerDidNotAnswer');
    expect(failures.of(connection._id.value)).toMatchObject([{ bookingId: 'b-1', subject: 'reservation' }]);
    expect((await connections.findById(connection._id.value))?.awaits('b-1')).toBe(true);

    expect((await handler.execute(confirmed(), contextOf().context)).isSuccess()).toBe(true);
    expect(channelManager.told).toHaveLength(1);
    expect(failures.of(connection._id.value)).toEqual([]);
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
