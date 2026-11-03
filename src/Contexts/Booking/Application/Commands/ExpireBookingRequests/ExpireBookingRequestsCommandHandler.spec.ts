import { jest } from '@jest/globals';

import { EventBus } from '@Architecture/Application/EventBus';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { Id } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';
import { InMemoryUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork';

import { Booking, BookedListing } from '@Contexts/Booking/Domain/Booking/Booking';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { Quote, QuotedListing } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';
import { PostgresBookings } from '@Contexts/Booking/Infrastructure/PostgresBookings';
import { PostgresListingCalendars } from '@Contexts/Booking/Infrastructure/PostgresListingCalendars';

import { ExpireBookingRequestsCommandEvent } from './ExpireBookingRequestsCommandEvent';
import { ExpireBookingRequestsCommandHandler } from './ExpireBookingRequestsCommandHandler';
import { nightsFrom } from '@Contexts/Booking/Domain/Night';

/** The price of each night of 2027, where the stays of these specs fall, at the listing's nightly price. */
const nightlyPrices = nightsFrom(new Date('2027-01-01T00:00:00Z'), 365).map(date => ({ date, nightlyPrice: 10000 }));
const listing: QuotedListing = {
  id: 'listing-1',
  hostId: 'host-1',
  city: 'Lisbon',
  status: 'published',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 2000,
  cancellationPolicy: 'flexible',
  minNights: 1,
  maxNights: 30,
  touristTax: 0,
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  discounts: { weeklyPercent: 0, monthlyPercent: 0 },
  bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
  arrivalDays: {
    checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
    checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
  },
  nightlyPrices,
};
const onRequest: BookedListing = { ...listing, bookingMode: 'request' };
const traveller = new Id('traveller-1');

/** A stay booked as a request at `madeAt`, which expires `ttlSeconds` later, from a quote given just before. */
function requestMadeAt(
  madeAt: Date,
  ttlSeconds: number,
  checkIn: string,
  checkOut: string,
): { booking: Booking; nights: string[] } {
  const quotedAt = new Date(madeAt.getTime() - 1000);
  const quote = Quote.create({
    listing,
    traveller,
    stay: QuoteStay.create({ checkIn, checkOut, guests: 2 }).data as QuoteStay,
    nightsFree: true,
    ttlSeconds: 1800,
    at: quotedAt,
  }).data as Quote;
  const booking = Booking.book({
    quote,
    listing: onRequest,
    traveller,
    at: madeAt,
    requestTtlSeconds: ttlSeconds,
    paymentTtlSeconds: 3600,
  }).data as Booking;
  return { booking, nights: quote.stay.nightList };
}

let database: PostgresDatabase;
let bookings: PostgresBookings;
let calendars: PostgresListingCalendars;
let outbox: InMemoryOutbox;
const eventBus = { connect: jest.fn(), publish: jest.fn(), subscribe: jest.fn() } as unknown as EventBus;

beforeEach(async () => {
  database = await openEphemeralDatabase();
  bookings = new PostgresBookings(database);
  calendars = new PostgresListingCalendars(database);
  await database.migrate();
  outbox = new InMemoryOutbox();
});

afterEach(async () => {
  await database.close();
});

const context = () =>
  new ExecutionContext({
    traceId: 'sweep',
    eventBus,
    unitOfWork: new InMemoryUnitOfWork([outbox.store], outbox),
    auth: {},
  });

describe('The sweep that expires requests nobody decided', () => {
  it('expires the requests past their time, frees their nights, and keeps the ones still waiting', async () => {
    const now = Date.now();
    const expiredOne = requestMadeAt(new Date(now - 5000), 1, '2027-08-02', '2027-08-06');
    const waiting = requestMadeAt(new Date(now - 5000), 3600, '2027-08-10', '2027-08-13');

    const calendar = ListingCalendar.create({ listingId: 'listing-1', hostId: new Id('host-1') });
    calendar.take(new Id(expiredOne.booking.id), expiredOne.nights, {
      heldUntil: expiredOne.booking.expiresAt,
      at: new Date(now - 5000),
    });
    calendar.take(new Id(waiting.booking.id), waiting.nights, {
      heldUntil: waiting.booking.expiresAt,
      at: new Date(now - 5000),
    });
    await calendars.save(calendar);
    await bookings.save(expiredOne.booking);
    await bookings.save(waiting.booking);

    const result = await new ExpireBookingRequestsCommandHandler(bookings, calendars).execute(
      ExpireBookingRequestsCommandEvent.set({}),
      context(),
    );
    expect(result.isSuccess()).toBe(true);

    expect((await bookings.findById(expiredOne.booking.id))!.toSnapshot().status).toBe('expired');
    expect((await bookings.findById(waiting.booking.id))!.toSnapshot().status).toBe('requested');

    const after = (await calendars.findByListing('listing-1'))!;
    expect(after.givesEveryNight(expiredOne.nights)).toBe(true);
    expect(after.givesEveryNight(waiting.nights)).toBe(false);
  });

  it('expires nothing, and changes nothing, when no request is past its time', async () => {
    const waiting = requestMadeAt(new Date(), 3600, '2027-09-02', '2027-09-05');
    await bookings.save(waiting.booking);

    const result = await new ExpireBookingRequestsCommandHandler(bookings, calendars).execute(
      ExpireBookingRequestsCommandEvent.set({}),
      context(),
    );
    expect(result.isSuccess()).toBe(true);
    expect((await bookings.findById(waiting.booking.id))!.toSnapshot().status).toBe('requested');
  });
});
