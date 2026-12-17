import { Id } from '@Architecture/Domain';

import { Quote, QuotedListing } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';

import { Booking, BookedListing } from './Booking';
import { BookingIsPaid, BookingLapseHeld, BookingNotLapsable, PaymentNotOverdue } from './BookingExceptions';

const quotedAt = new Date('2027-03-01T10:00:00Z');
const traveller = new Id('traveller-1');
const host = new Id('host-1');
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
const onRequest: BookedListing = { ...listing, bookingMode: 'request' };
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
    booking.markPaid(new Date(at.getTime() + 1000), 'card');

    expect(booking.lapse(later).error).toBeInstanceOf(BookingIsPaid);
    expect(booking.toSnapshot().status).toBe('confirmed');
  });

  it('is not marked paid, and nobody is told so, when the money comes in after it lapsed or was cancelled', () => {
    const lapsed = confirmed();
    lapsed.lapse(later);
    lapsed.pullDomainEvents();
    lapsed.markPaid(new Date(later.getTime() + 1000), 'card');
    expect(lapsed.toSnapshot().paidAt).toBeNull();
    expect(lapsed.pullDomainEvents()).toEqual([]);

    const cancelled = confirmed();
    cancelled.cancel({ id: traveller, managesOrganisation: false }, at);
    cancelled.pullDomainEvents();
    cancelled.markPaid(new Date(at.getTime() + 1000), 'card');
    expect(cancelled.toSnapshot().paidAt).toBeNull();
    expect(cancelled.pullDomainEvents()).toEqual([]);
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

describe('A proof of transfer holds the lapse while the host side checks it (feature 73)', () => {
  const sent = new Date(at.getTime() + 60_000);

  it('does not lapse past its deadline while a proof holds it, and keeps its deadline', () => {
    const booking = confirmed();
    booking.pullDomainEvents();

    booking.holdLapse('proof-1', sent);
    expect(booking.lapseHeld).toBe(true);
    expect(booking.dueBy).toEqual(due);
    expect(booking.pullDomainEvents().map(event => event.constructor.name)).toEqual(['BookingLapseHeldEvent']);

    const lapsed = booking.lapse(later);
    expect(lapsed.isFailure()).toBe(true);
    expect(lapsed.error).toBeInstanceOf(BookingLapseHeld);
    expect(booking.toSnapshot().status).toBe('confirmed');
  });

  it('hears the same proof twice as nothing new', () => {
    const booking = confirmed();
    booking.holdLapse('proof-1', sent);
    booking.pullDomainEvents();

    booking.holdLapse('proof-1', sent);
    expect(booking.pullDomainEvents()).toEqual([]);
  });

  it('lapses again under its original deadline once the proof is contested', () => {
    const booking = confirmed();
    booking.holdLapse('proof-1', sent);
    booking.pullDomainEvents();

    booking.resumeLapse('proof-1', later);
    expect(booking.lapseHeld).toBe(false);
    expect(booking.pullDomainEvents().map(event => event.constructor.name)).toEqual(['BookingLapseResumedEvent']);
    booking.resumeLapse('proof-1', later);
    expect(booking.pullDomainEvents()).toEqual([]);

    expect(booking.lapse(later).isSuccess()).toBe(true);
    expect(booking.changes().at(-1)).toEqual({ status: 'lapsed', by: null, at: due.toISOString() });
  });

  it('holds nothing for a booking already paid or no longer confirmed', () => {
    const paid = confirmed();
    paid.markPaid(sent, 'card');
    paid.pullDomainEvents();
    paid.holdLapse('proof-1', sent);
    expect(paid.lapseHeld).toBe(false);
    expect(paid.pullDomainEvents()).toEqual([]);

    const lapsed = confirmed();
    lapsed.lapse(later);
    lapsed.holdLapse('proof-1', later);
    expect(lapsed.lapseHeld).toBe(false);
  });

  it('keeps the hold through the snapshot', () => {
    const booking = confirmed();
    booking.holdLapse('proof-1', sent);
    const read = Booking.fromSnapshot(booking.toSnapshot());
    expect(read.lapseHeld).toBe(true);
    expect(read.toSnapshot().lapseHeldBy).toBe('proof-1');
  });
});

describe('A payment under way at the provider holds the lapse until it succeeds or fails (ADR 34)', () => {
  const started = new Date(due.getTime() - 60_000);

  it('does not lapse past its deadline while a payment started before it is under way', () => {
    const booking = confirmed();
    booking.pullDomainEvents();

    booking.holdLapseWhilePaying('payment-1', started, started);
    expect(booking.lapseHeld).toBe(true);
    expect(booking.dueBy).toEqual(due);
    expect(booking.pullDomainEvents().map(event => event.constructor.name)).toEqual(['BookingLapseHeldEvent']);

    const lapsed = booking.lapse(later);
    expect(lapsed.error).toBeInstanceOf(BookingLapseHeld);
    expect(booking.toSnapshot().status).toBe('confirmed');
  });

  it('holds nothing for a payment started after the deadline', () => {
    const booking = confirmed();
    booking.pullDomainEvents();

    booking.holdLapseWhilePaying('payment-1', new Date(due.getTime() + 1), later);
    expect(booking.lapseHeld).toBe(false);
    expect(booking.pullDomainEvents()).toEqual([]);
    expect(booking.lapse(later).isSuccess()).toBe(true);
  });

  it('lapses under its original deadline once the payment failed', () => {
    const booking = confirmed();
    booking.holdLapseWhilePaying('payment-1', started, started);
    booking.pullDomainEvents();

    booking.resumeLapse('payment-1', later);
    expect(booking.lapseHeld).toBe(false);
    expect(booking.lapse(later).isSuccess()).toBe(true);
    expect(booking.changes().at(-1)).toEqual({ status: 'lapsed', by: null, at: due.toISOString() });
  });
});

describe('The traveller is reminded before the deadline, and the host is told of a lapse (the payment-deadline storm)', () => {
  const LEAD = 900;
  const early = new Date(due.getTime() - LEAD * 1000 - 1000);
  const close = new Date(due.getTime() - LEAD * 1000 + 1000);

  it('reminds the traveller once, within the lead before the deadline, and records it', () => {
    const booking = confirmed();
    booking.pullDomainEvents();

    expect(booking.remindPayment(early, LEAD)).toBe(false);
    expect(booking.remindPayment(close, LEAD)).toBe(true);
    const [reminder] = booking.pullDomainEvents();
    expect(reminder.constructor.name).toBe('PaymentReminderDueEvent');
    expect(reminder.payload).toEqual({
      bookingId: booking.id,
      listingId: 'listing-1',
      travellerId: 'traveller-1',
      hostId: 'host-1',
      dueBy: due.toISOString(),
    });

    expect(booking.remindPayment(new Date(close.getTime() + 1000), LEAD)).toBe(false);
    expect(Booking.fromSnapshot(booking.toSnapshot()).remindPayment(close, LEAD)).toBe(false);
  });

  it('reminds nobody of a booking paid, held by a proof, lapsed, or past its deadline', () => {
    const paid = confirmed();
    paid.markPaid(at, 'card');
    expect(paid.remindPayment(close, LEAD)).toBe(false);

    const held = confirmed();
    held.holdLapse('proof-1', at);
    expect(held.remindPayment(close, LEAD)).toBe(false);

    expect(confirmed().remindPayment(later, LEAD)).toBe(false);

    const lapsed = confirmed();
    lapsed.lapse(later);
    expect(lapsed.remindPayment(close, LEAD)).toBe(false);
  });

  it('names the traveller and the host in the lapse, so the host is told', () => {
    const booking = confirmed();
    booking.pullDomainEvents();
    booking.lapse(later);
    expect(booking.pullDomainEvents()[0].payload).toEqual({
      bookingId: booking.id,
      listingId: 'listing-1',
      travellerId: 'traveller-1',
      hostId: 'host-1',
    });
  });
});
