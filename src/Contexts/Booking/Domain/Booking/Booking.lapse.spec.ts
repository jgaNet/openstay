import { Id } from '@Architecture/Domain';

import { Quote, QuotedListing } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';
import { nightsFrom } from '@Contexts/Booking/Domain/Night';

import { Booking, BookedListing } from './Booking';
import { BookingIsPaid, BookingNotLapsable, PaymentNotOverdue } from './BookingExceptions';

const quotedAt = new Date('2027-03-01T10:00:00Z');
const traveller = new Id('traveller-1');
const host = new Id('host-1');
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
  touristTax: 500,
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  discounts: { weeklyPercent: 0, monthlyPercent: 0 },
  bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
  arrivalDays: {
    checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
    checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
  },
  nightlyPrices,
};
const instant: BookedListing = { ...listing, bookingMode: 'instant' };
const onRequest: BookedListing = { ...listing, bookingMode: 'request' };
const quote = (): Quote =>
  Quote.create({
    listing,
    traveller,
    stay: QuoteStay.create({ checkIn: '2027-03-02', checkOut: '2027-03-05', guests: 2 }).data as QuoteStay,
    nightsFree: true,
    ttlSeconds: 1800,
    at: quotedAt,
  }).data as Quote;

const DAY = 86400;
const PAY = 3600;
const at = new Date('2027-03-01T10:10:00Z');
/** The moment the payment of a booking confirmed at `at` is due by. */
const due = new Date(at.getTime() + PAY * 1000);
const later = new Date(due.getTime() + 1000);

const confirmed = (): Booking =>
  Booking.book({
    quote: quote(),
    listing: instant,
    traveller,
    at,
    requestTtlSeconds: DAY,
    paymentTtlSeconds: PAY,
  }).data as Booking;

describe('A booking owes its payment by a deadline, and lapses past it (ADR 34)', () => {
  it('owes its payment by the payment time after its confirmation, and a request has no deadline until accepted', () => {
    expect(confirmed().dueBy).toEqual(due);

    const requested = Booking.book({
      quote: quote(),
      listing: onRequest,
      traveller,
      at,
      requestTtlSeconds: DAY,
      paymentTtlSeconds: PAY,
    }).data as Booking;
    expect(requested.dueBy).toBeNull();

    const acceptedAt = new Date(at.getTime() + 1000);
    expect(requested.accept({ id: host, managesOrganisation: false }, acceptedAt, PAY).isSuccess()).toBe(true);
    expect(requested.dueBy).toEqual(new Date(acceptedAt.getTime() + PAY * 1000));
  });

  it('lapses past its deadline with nobody acting, records it, and dates the step at the deadline', () => {
    const booking = confirmed();

    expect(booking.lapse(later).isSuccess()).toBe(true);
    expect(booking.toSnapshot().status).toBe('lapsed');
    expect(booking.changes().at(-1)).toEqual({ status: 'lapsed', by: null, at: due.toISOString() });
    expect(booking.pullDomainEvents().map(event => event.constructor.name)).toEqual([
      'BookingConfirmedEvent',
      'BookingLapsedEvent',
    ]);
  });

  it('does not lapse again once lapsed', () => {
    const booking = confirmed();
    booking.lapse(later);

    expect(booking.lapse(later).error).toBeInstanceOf(BookingNotLapsable);
  });

  it('does not lapse before its deadline', () => {
    const booking = confirmed();

    expect(booking.lapse(new Date(due.getTime() - 1)).error).toBeInstanceOf(PaymentNotOverdue);
    expect(booking.toSnapshot().status).toBe('confirmed');
  });

  it('does not lapse once it is paid, and its payment time is not the one that lapses it', () => {
    const booking = confirmed();
    booking.markPaid(new Date(at.getTime() + 1000));

    expect(booking.lapse(later).error).toBeInstanceOf(BookingIsPaid);
    expect(booking.toSnapshot().status).toBe('confirmed');
  });

  it('is no longer cancelled, changed or paid once lapsed, and a waiting request does not lapse', () => {
    const booking = confirmed();
    booking.lapse(later);

    expect(booking.cancel({ id: traveller, managesOrganisation: false }, later).isFailure()).toBe(true);
    expect(booking.checkChangeBy(traveller).isFailure()).toBe(true);

    const request = Booking.book({
      quote: quote(),
      listing: onRequest,
      traveller,
      at,
      requestTtlSeconds: DAY,
      paymentTtlSeconds: PAY,
    }).data as Booking;
    expect(request.lapse(later).error).toBeInstanceOf(BookingNotLapsable);
  });

  it('keeps its deadline through the snapshot', () => {
    const booking = confirmed();
    const restored = Booking.fromSnapshot(booking.toSnapshot());

    expect(restored.dueBy).toEqual(due);
    expect(restored.toSnapshot().dueBy).toBe(due.toISOString());
  });
});
