import { Id } from '@Architecture/Domain';

import { Quote, QuotedListing } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';

import { Booking, BookedListing } from './Booking';
import { IdempotencyKey } from './IdempotencyKey';
import { BookingNotRequested, NotTheBookingHost, RequestExpired, RequestNotExpired } from './BookingExceptions';

const quotedAt = new Date('2027-03-01T10:00:00Z');
const traveller = new Id('traveller-1');
const host = new Id('host-1');
const listing: QuotedListing = {
  id: 'listing-1',
  hostId: 'host-1',
  status: 'published',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 2000,
  cancellationPolicy: 'flexible',
  minNights: 1,
  maxNights: 30,
  touristTax: 500,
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
const at = new Date('2027-03-01T10:10:00Z');
const made = (bookingListing: BookedListing, madeAt: Date = at) =>
  Booking.book({ quote: quote(), listing: bookingListing, traveller, at: madeAt, requestTtlSeconds: DAY })
    .data as Booking;

describe('Booking', () => {
  it('is confirmed at once from the traveller’s valid quote at an instant listing, keeps its lines and policy, and records that it was confirmed', () => {
    const result = Booking.book({ quote: quote(), listing: instant, traveller, at, requestTtlSeconds: DAY });
    expect(result.isSuccess()).toBe(true);
    const booking = result.data as Booking;
    const s = booking.toSnapshot();
    expect(s).toMatchObject({
      listingId: 'listing-1',
      hostId: 'host-1',
      cancellationPolicy: 'flexible',
      checkIn: '2027-03-02',
      status: 'confirmed',
      expiresAt: null,
    });
    expect(booking.total).toBe(35000);
    expect(s.idempotencyKey).toBeNull();
    expect(booking.pullDomainEvents().map(event => event.constructor.name)).toEqual(['BookingConfirmedEvent']);
  });

  it('keeps the key it was made with', () => {
    const key = IdempotencyKey.from('abc').data as IdempotencyKey;
    expect(
      (
        Booking.book({
          quote: quote(),
          listing: instant,
          traveller,
          idempotencyKey: key,
          at,
          requestTtlSeconds: DAY,
        }).data as Booking
      ).toSnapshot().idempotencyKey,
    ).toBe('abc');
  });

  it('is refused for a quote of someone else, an expired quote, and a listing no longer published', () => {
    const book = (overrides: Partial<{ traveller: Id; at: Date; listing: BookedListing }>) =>
      Booking.book({
        quote: quote(),
        listing: instant,
        traveller,
        at,
        requestTtlSeconds: DAY,
        ...overrides,
      });
    expect(book({ traveller: new Id('other') }).isFailure()).toBe(true);
    expect(book({ at: new Date('2027-03-01T10:30:00Z') }).isFailure()).toBe(true);
    expect(book({ listing: { ...instant, status: 'suspended' } }).isFailure()).toBe(true);
  });

  it('is rebuilt from storage and records nothing', () => {
    const booked = made(onRequest);
    const rebuilt = Booking.fromSnapshot({ ...booked.toSnapshot(), version: 1 });

    expect(rebuilt.toSnapshot()).toEqual({ ...booked.toSnapshot(), version: 1 });
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });

  it('is a request waiting for its host at a listing in request mode, expiring after the request time', () => {
    const booking = made(onRequest);
    expect(booking.toSnapshot()).toMatchObject({
      status: 'requested',
      expiresAt: new Date(at.getTime() + DAY * 1000).toISOString(),
    });
    expect(booking.pullDomainEvents().map(event => event.constructor.name)).toEqual(['BookingRequestedEvent']);
  });

  it('reads as expired as soon as its time has passed, without anyone acting on it', () => {
    const booking = made(onRequest);
    expect(booking.statusAt(new Date(at.getTime() + DAY * 1000 - 1))).toBe('requested');
    expect(booking.statusAt(new Date(at.getTime() + DAY * 1000))).toBe('expired');
  });

  it('is accepted by the host while it waits, and confirmed; the host decides only while it waits', () => {
    const booking = made(onRequest);
    booking.pullDomainEvents();
    expect(booking.accept(host, new Date(at.getTime() + 1000)).isSuccess()).toBe(true);
    expect(booking.toSnapshot()).toMatchObject({ status: 'confirmed', expiresAt: null });
    expect(booking.pullDomainEvents().map(event => event.constructor.name)).toEqual(['BookingRequestAcceptedEvent']);
    expect(booking.decline(host, new Date(at.getTime() + 2000)).error).toBeInstanceOf(BookingNotRequested);
  });

  it('is declined by the host while it waits', () => {
    const booking = made(onRequest);
    booking.pullDomainEvents();
    expect(booking.decline(host, at).isSuccess()).toBe(true);
    expect(booking.toSnapshot().status).toBe('declined');
    expect(booking.pullDomainEvents().map(event => event.constructor.name)).toEqual(['BookingDeclinedEvent']);
  });

  it('is decided only by the host of its listing, and never once it expired', () => {
    const booking = made(onRequest);
    expect(booking.accept(traveller, at).error).toBeInstanceOf(NotTheBookingHost);
    expect(booking.decline(new Id('other'), at).error).toBeInstanceOf(NotTheBookingHost);

    const late = new Date(at.getTime() + DAY * 1000);
    expect(booking.accept(host, late).error).toBeInstanceOf(RequestExpired);
    expect(booking.decline(host, late).error).toBeInstanceOf(RequestExpired);
  });

  it('is expired by the sweep once its time has passed, and not before', () => {
    const booking = made(onRequest);
    booking.pullDomainEvents();
    expect(booking.expire(new Date(at.getTime() + DAY * 1000 - 1)).error).toBeInstanceOf(RequestNotExpired);

    expect(booking.expire(new Date(at.getTime() + DAY * 1000)).isSuccess()).toBe(true);
    expect(booking.toSnapshot().status).toBe('expired');
    expect(booking.pullDomainEvents().map(event => event.constructor.name)).toEqual(['BookingRequestExpiredEvent']);
    expect(booking.accept(host, at).error).toBeInstanceOf(BookingNotRequested);
  });

  it('accepts a key of 1 to 255 characters only', () => {
    expect(IdempotencyKey.from('').isFailure()).toBe(true);
    expect(IdempotencyKey.from('x'.repeat(256)).isFailure()).toBe(true);
    expect(IdempotencyKey.from(7).isFailure()).toBe(true);
    expect(IdempotencyKey.from('x'.repeat(255)).isSuccess()).toBe(true);
  });
});
