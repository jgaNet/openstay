import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { IntegrationEvent } from '@Architecture/Domain/EventTypes';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import {
  BookingDeclinedIntegrationEvent,
  BookingRequestExpiredIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';
import { BookingRequestWithdrawnIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingRequestWithdrawnIntegrationEvents';

import { BookingDeclinedIntegrationEventHandler } from '@Contexts/Trips/Application/Events/BookingDeclinedIntegrationEventHandler';
import { BookingRequestExpiredIntegrationEventHandler } from '@Contexts/Trips/Application/Events/BookingRequestExpiredIntegrationEventHandler';
import { BookingRequestWithdrawnIntegrationEventHandler } from '@Contexts/Trips/Application/Events/BookingRequestWithdrawnIntegrationEventHandler';
import { Trip } from '@Contexts/Trips/Domain/Trip/Trip';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { PostgresTrips } from '@Contexts/Trips/Infrastructure/PostgresTrips';

const AT = new Date('2027-07-01T10:00:00Z');
const OWNER = 'owner-1';
const ended = { bookingId: 'b-1', listingId: 'listing-1', travellerId: OWNER };

/** Each of the three ways a request ends without becoming a stay, as Booking says it, with the reaction Trips has to it. */
const cases: [
  string,
  (trips: ITripRepository) => EventHandler<IntegrationEvent<object>>,
  () => IntegrationEvent<object>,
][] = [
  [
    'withdrawn by its traveller',
    trips => new BookingRequestWithdrawnIntegrationEventHandler(trips, () => AT) as never,
    () =>
      BookingRequestWithdrawnIntegrationEvent.set({
        ...ended,
        hostId: 'host-1',
        checkIn: '2027-07-10',
        checkOut: '2027-07-13',
        withdrawnAt: AT.toISOString(),
      }),
  ],
  [
    'declined by its host',
    trips => new BookingDeclinedIntegrationEventHandler(trips, () => AT) as never,
    () => BookingDeclinedIntegrationEvent.set(ended),
  ],
  [
    'expired undecided',
    trips => new BookingRequestExpiredIntegrationEventHandler(trips, () => AT) as never,
    () => BookingRequestExpiredIntegrationEvent.set(ended),
  ],
];

describe('a request that will never be a stay leaves its stage marked no longer booked (the withdraw-a-request storm)', () => {
  let database: PostgresDatabase;
  let trips: PostgresTrips;
  let bus: InMemoryEventBus;

  const context = () =>
    new ExecutionContext({
      traceId: 'request-ended',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    trips = new PostgresTrips(database);
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => AT });
    await database.migrate();
  });

  afterEach(() => database.close());

  /** A trip of one stage, holding the request b-1 on its nights. */
  const tripWithRequest = async (): Promise<string> => {
    const trip = Trip.plan({
      ownerId: OWNER,
      name: 'Atlantic coast',
      stages: [{ place: { name: 'La Rochelle' }, checkIn: '2027-07-10', checkOut: '2027-07-13' }],
      invitation: 'invite-1',
      calendarSecret: 'secret-1',
      at: AT,
    }).data as Trip;
    trip.takeBooking({
      booking: { bookingId: 'b-1', travellerId: OWNER, checkIn: '2027-07-10', checkOut: '2027-07-13' },
      at: AT,
    });
    trip.pullDomainEvents();
    expect((await trips.save(trip)).isSuccess()).toBe(true);
    return trip.id;
  };

  it.each(cases)(
    'marks the stage of a request %s, keeps it, and records it once however often it is said',
    async (_, handlerOf, event) => {
      const id = await tripWithRequest();
      const handler = handlerOf(trips);

      expect((await handler.handle(bus.publish(event(), context()))).status).toBe('SENT');
      const marked = (await trips.findById(id))!.toSnapshot();
      expect(marked.stages).toHaveLength(1);
      expect(marked.stages[0]).toMatchObject({ bookingId: 'b-1', bookingCancelled: true });

      expect((await handler.handle(bus.publish(event(), context()))).status).toBe('SENT');
      expect((await trips.findById(id))!.version).toBe(marked.version);
    },
  );

  it.each(cases)('changes nothing when no trip holds the request %s', async (_, handlerOf, event) => {
    expect((await handlerOf(trips).handle(bus.publish(event(), context()))).status).toBe('SENT');
  });
});
