import { Id } from '@Architecture/Domain';

import { Quote, QuotedListing } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';

import { Booking, BookedListing } from './Booking';
import {
  BookingNoLongerCancellable,
  ArrivalAlreadySettled,
  ArrivalNotConfirmable,
  ArrivalNotYet,
  NotTheArrivingTraveller,
} from './BookingExceptions';
import {
  ArrivalConfirmedEvent,
  ArrivalInstructionsDueEvent,
  ArrivalPresumedEvent,
  BookingMarkedPaidEvent,
} from './BookingEvents';

const quotedAt = new Date('2027-03-01T10:00:00Z');
const traveller = new Id('traveller-1');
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
  touristTax: 500,
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
  arrivalDays: {
    checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
    checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
  },
};
const instant: BookedListing = { ...listing, bookingMode: 'instant' };
const quote = (): Quote =>
  Quote.create({
    listing,
    traveller,
    stay: QuoteStay.create({ checkIn: '2027-03-02', checkOut: '2027-03-05', guests: 2 }).data as QuoteStay,
    nightsFree: true,
    prices: [{ label: 'Nights', for: 'host', amount: 30000 }],
    nightlyPrices: [{ date: '2027-03-10', price: 30000 }],
    ttlSeconds: 1800,
    at: quotedAt,
  }).data as Quote;

const DAY = 86400;
const PAY = 3600;
const at = new Date('2027-03-01T10:10:00Z');
const paidAt = new Date('2027-03-01T10:20:00Z');
/** The check-in day, 2027-03-02, begins at midnight in Lisbon (UTC in winter); the traveller may arrive from 15:00. */
const dayStarts = new Date('2027-03-02T00:00:00Z');
const arrivesAt = new Date('2027-03-02T15:00:00Z');

const confirmed = (): Booking =>
  Booking.book({
    quote: quote(),
    listing: instant,
    traveller,
    at,
    requestTtlSeconds: DAY,
    paymentTtlSeconds: PAY,
  }).data as Booking;

const paid = (method: 'card' | 'direct' = 'card'): Booking => {
  const booking = confirmed();
  booking.markPaid(paidAt, method);
  return booking;
};

describe('A paid stay settles its arrival once: confirmed by its traveller, or presumed (feature arrival-held-payout)', () => {
  it('says how it was paid, with the parties and the total the host is told of', () => {
    const booking = confirmed();
    booking.markPaid(paidAt, 'card');
    const event = booking.pullDomainEvents().find(e => e instanceof BookingMarkedPaidEvent) as BookingMarkedPaidEvent;
    expect(event.payload).toMatchObject({
      method: 'card',
      travellerId: 'traveller-1',
      hostId: 'host-1',
      checkIn: '2027-03-02',
    });
    expect(booking.toSnapshot().paidBy).toBe('card');
  });

  it('lets the instructions of a paid stay fall due once, with the instructions as they stand', () => {
    const booking = paid('direct');
    booking.pullDomainEvents();
    expect(
      booking.dueArrivalInstructions(dayStarts, { arrivesAt, timeZone: 'Europe/Lisbon', instructions: 'Code 1234' }),
    ).toBe(true);
    expect(
      booking.dueArrivalInstructions(dayStarts, { arrivesAt, timeZone: 'Europe/Lisbon', instructions: 'Code 1234' }),
    ).toBe(false);
    const events = booking.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect((events[0] as ArrivalInstructionsDueEvent).payload).toMatchObject({
      instructions: 'Code 1234',
      arrivesAt: arrivesAt.toISOString(),
    });
    expect(
      confirmed().dueArrivalInstructions(dayStarts, { arrivesAt, timeZone: 'Europe/Lisbon', instructions: null }),
    ).toBe(false);
  });

  it('is confirmed by its traveller from the check-in day on, and only once', () => {
    const booking = paid();
    expect(booking.confirmArrival(new Id('someone'), arrivesAt, dayStarts).error).toBeInstanceOf(
      NotTheArrivingTraveller,
    );
    expect(booking.confirmArrival(traveller, new Date(dayStarts.getTime() - 1), dayStarts).error).toBeInstanceOf(
      ArrivalNotYet,
    );
    expect(confirmed().confirmArrival(traveller, arrivesAt, dayStarts).error).toBeInstanceOf(ArrivalNotConfirmable);

    booking.pullDomainEvents();
    expect(booking.confirmArrival(traveller, dayStarts, dayStarts).isSuccess()).toBe(true);
    expect(booking.pullDomainEvents()[0]).toBeInstanceOf(ArrivalConfirmedEvent);
    expect(booking.arrival).toEqual({ how: 'confirmed', at: dayStarts.toISOString() });
    expect(booking.confirmArrival(traveller, arrivesAt, dayStarts).error).toBeInstanceOf(ArrivalAlreadySettled);
    expect(booking.presumeArrival(new Date(arrivesAt.getTime() + 2 * DAY * 1000), arrivesAt)).toBe(false);
  });

  it('is presumed 24 hours after the arrival time for a card payment, and never before', () => {
    const booking = paid();
    booking.pullDomainEvents();
    expect(booking.presumeArrival(new Date(arrivesAt.getTime() + DAY * 1000 - 1), arrivesAt)).toBe(false);
    expect(booking.presumeArrival(new Date(arrivesAt.getTime() + DAY * 1000), arrivesAt)).toBe(true);
    expect(booking.pullDomainEvents()[0]).toBeInstanceOf(ArrivalPresumedEvent);
    expect(booking.confirmArrival(traveller, arrivesAt, dayStarts).error).toBeInstanceOf(ArrivalAlreadySettled);

    expect(paid('direct').presumeArrival(new Date(arrivesAt.getTime() + 2 * DAY * 1000), arrivesAt)).toBe(false);
  });

  it('is no longer cancelled once its arrival is settled, by its traveller, its host or the platform (ADR 140)', () => {
    const booking = paid();
    booking.confirmArrival(traveller, arrivesAt, dayStarts);
    const later = new Date(arrivesAt.getTime() + DAY * 1000);
    expect(booking.cancel({ id: traveller, managesOrganisation: false }, later).error).toBeInstanceOf(
      BookingNoLongerCancellable,
    );
    expect(booking.cancel({ id: new Id('host-1'), managesOrganisation: false }, later).error).toBeInstanceOf(
      BookingNoLongerCancellable,
    );
    expect(booking.cancelByPlatform(later).error).toBeInstanceOf(BookingNoLongerCancellable);
    expect(booking.toSnapshot().status).toBe('confirmed');

    // Before the arrival is settled, the paid stay is cancelled as it always was.
    expect(paid().cancel({ id: traveller, managesOrganisation: false }, arrivesAt).isSuccess()).toBe(true);
  });

  it('keeps how it was paid and its arrival when rebuilt from storage', () => {
    const booking = paid();
    booking.confirmArrival(traveller, arrivesAt, dayStarts);
    const read = Booking.fromSnapshot(booking.toSnapshot());
    expect(read.toSnapshot()).toMatchObject({ paidBy: 'card', arrival: { how: 'confirmed' } });
    expect(read.pullDomainEvents()).toHaveLength(0);
  });
});
