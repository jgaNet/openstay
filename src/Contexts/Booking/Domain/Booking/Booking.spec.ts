import { Id } from '@Architecture/Domain';

import { Quote, QuotedListing } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';

import { arrivalSettledBy, Booking, BookedListing } from './Booking';
import { IdempotencyKey } from './IdempotencyKey';
import {
  BookingDatesNotChangeable,
  BookingNotConfirmed,
  BookingNotRequested,
  NotABookingParty,
  NotTheBookingHost,
  NotTheBookingTraveller,
  RequestExpired,
  RequestNotExpired,
} from './BookingExceptions';

const quotedAt = new Date('2027-03-01T10:00:00Z');
const traveller = new Id('traveller-1');
const host = new Id('host-1');
/** The price of each night of 2027, where the stays of these specs fall, at the listing's nightly price. */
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
const made = (bookingListing: BookedListing, madeAt: Date = at) =>
  Booking.book({
    quote: quote(),
    listing: bookingListing,
    traveller,
    at: madeAt,
    requestTtlSeconds: DAY,
    paymentTtlSeconds: PAY,
  }).data as Booking;

describe('Booking', () => {
  it('is confirmed at once from the traveller’s valid quote at an instant listing, keeps its lines and policy, and records that it was confirmed', () => {
    const result = Booking.book({
      quote: quote(),
      listing: instant,
      traveller,
      at,
      requestTtlSeconds: DAY,
      paymentTtlSeconds: PAY,
    });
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
          paymentTtlSeconds: PAY,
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
        paymentTtlSeconds: PAY,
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
    expect(
      booking.accept({ id: host, managesOrganisation: false }, new Date(at.getTime() + 1000), PAY).isSuccess(),
    ).toBe(true);
    expect(booking.toSnapshot()).toMatchObject({ status: 'confirmed', expiresAt: null });
    expect(booking.pullDomainEvents().map(event => event.constructor.name)).toEqual(['BookingRequestAcceptedEvent']);
    expect(
      booking.decline({ id: host, managesOrganisation: false }, new Date(at.getTime() + 2000)).error,
    ).toBeInstanceOf(BookingNotRequested);
  });

  it('is declined by the host while it waits', () => {
    const booking = made(onRequest);
    booking.pullDomainEvents();
    expect(booking.decline({ id: host, managesOrganisation: false }, at).isSuccess()).toBe(true);
    expect(booking.toSnapshot().status).toBe('declined');
    const [declined] = booking.pullDomainEvents();
    expect(declined.constructor.name).toBe('BookingDeclinedEvent');
    // Its traveller is told (ADR 120).
    expect(declined.payload).toMatchObject({ travellerId: traveller.value });
  });

  it('is decided only by the host of its listing, and never once it expired', () => {
    const booking = made(onRequest);
    expect(booking.accept({ id: traveller, managesOrganisation: false }, at, PAY).error).toBeInstanceOf(
      NotTheBookingHost,
    );
    expect(booking.decline({ id: new Id('other'), managesOrganisation: false }, at).error).toBeInstanceOf(
      NotTheBookingHost,
    );

    const late = new Date(at.getTime() + DAY * 1000);
    expect(booking.accept({ id: host, managesOrganisation: false }, late, PAY).error).toBeInstanceOf(RequestExpired);
    expect(booking.decline({ id: host, managesOrganisation: false }, late).error).toBeInstanceOf(RequestExpired);
  });

  it('is expired by the sweep once its time has passed, and not before', () => {
    const booking = made(onRequest);
    booking.pullDomainEvents();
    expect(booking.expire(new Date(at.getTime() + DAY * 1000 - 1)).error).toBeInstanceOf(RequestNotExpired);

    expect(booking.expire(new Date(at.getTime() + DAY * 1000)).isSuccess()).toBe(true);
    expect(booking.toSnapshot().status).toBe('expired');
    const [expired] = booking.pullDomainEvents();
    expect(expired.constructor.name).toBe('BookingRequestExpiredEvent');
    expect(expired.payload).toMatchObject({ travellerId: traveller.value });
    expect(booking.accept({ id: host, managesOrganisation: false }, at, PAY).error).toBeInstanceOf(BookingNotRequested);
  });

  it('accepts a key of 1 to 255 characters only', () => {
    expect(IdempotencyKey.from('').isFailure()).toBe(true);
    expect(IdempotencyKey.from('x'.repeat(256)).isFailure()).toBe(true);
    expect(IdempotencyKey.from(7).isFailure()).toBe(true);
    expect(IdempotencyKey.from('x'.repeat(255)).isSuccess()).toBe(true);
  });
});

describe('A confirmed booking is cancelled once, by its traveller or its host', () => {
  const stranger = new Id('stranger-1');
  // The stay is 3 nights; the cancellation of 2027-03-01 is 1 day before check-in on 2027-03-02.
  const confirmed = () => made(instant);

  it('is cancelled by its traveller, who is told what is refundable, and records it', () => {
    const booking = confirmed();
    booking.pullDomainEvents();
    expect(booking.cancel({ id: traveller, managesOrganisation: false }, at).isSuccess()).toBe(true);

    expect(booking.toSnapshot()).toMatchObject({
      status: 'cancelled',
      cancellation: { by: 'traveller', at: at.toISOString(), refundable: 35000 },
    });
    expect(booking.statusAt(new Date('2027-06-01T00:00:00Z'))).toBe('cancelled');
    expect(booking.pullDomainEvents().map(event => event.constructor.name)).toEqual(['BookingCancelledEvent']);
  });

  it('is cancelled by the host of its listing, and everything is refundable', () => {
    const booking = confirmed();
    expect(booking.cancel({ id: host, managesOrganisation: false }, at).isSuccess()).toBe(true);
    expect(booking.toSnapshot().cancellation).toEqual({
      by: 'host',
      at: at.toISOString(),
      refundable: 35000,
    });
  });

  it('is refused for anyone who is neither its traveller nor its host', () => {
    const booking = confirmed();
    expect(booking.cancel({ id: stranger, managesOrganisation: false }, at).error).toBeInstanceOf(NotABookingParty);
    expect(booking.toSnapshot().status).toBe('confirmed');
  });

  it('is cancelled once only: a second cancellation is refused and changes nothing', () => {
    const booking = confirmed();
    booking.cancel({ id: traveller, managesOrganisation: false }, at);
    const once = booking.toSnapshot();
    expect(booking.cancel({ id: host, managesOrganisation: false }, at).error).toBeInstanceOf(BookingNotConfirmed);
    expect(booking.toSnapshot()).toEqual(once);
  });

  it('is refused to the host for a request still waiting for them: they decline it', () => {
    const request = made(onRequest);
    expect(request.cancel({ id: host, managesOrganisation: false }, at).error).toBeInstanceOf(BookingNotConfirmed);
    expect(request.cancel({ id: new Id('manager-1'), managesOrganisation: true }, at).error).toBeInstanceOf(
      BookingNotConfirmed,
    );
    expect(request.toSnapshot().status).toBe('requested');
  });

  it('keeps the cancellation it was stored with, and records nothing when rebuilt', () => {
    const booking = confirmed();
    booking.cancel({ id: traveller, managesOrganisation: false }, at);
    const rebuilt = Booking.fromSnapshot({ ...booking.toSnapshot(), version: 2 });
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    expect(rebuilt.toSnapshot().cancellation).toEqual(booking.toSnapshot().cancellation);
  });
});

describe('A request still waiting for its host is withdrawn by its traveller (the withdraw-a-request storm)', () => {
  const later = new Date(at.getTime() + 60_000);

  it('is withdrawn by its traveller: it no longer expires, refunds nothing, and records its own fact, never a cancellation', () => {
    const request = made(onRequest);
    request.pullDomainEvents();
    expect(request.cancel({ id: traveller, managesOrganisation: false }, later).isSuccess()).toBe(true);

    expect(request.toSnapshot()).toMatchObject({ status: 'withdrawn', expiresAt: null, cancellation: null });
    expect(request.statusAt(new Date(at.getTime() + DAY * 1000 * 2))).toBe('withdrawn');
    expect(request.changes()).toContainEqual({ status: 'withdrawn', by: traveller.value, at: later.toISOString() });
    const events = request.pullDomainEvents();
    expect(events.map(event => event.constructor.name)).toEqual(['BookingRequestWithdrawnEvent']);
    expect(events[0].payload).toEqual({
      bookingId: request.id,
      listingId: 'listing-1',
      travellerId: traveller.value,
      hostId: host.value,
      checkIn: '2027-03-02',
      checkOut: '2027-03-05',
      withdrawnAt: later.toISOString(),
    });
  });

  it('is refused once it reads as expired, and changes nothing', () => {
    const request = made(onRequest);
    request.pullDomainEvents();
    const late = new Date(at.getTime() + DAY * 1000);
    const refused = request.cancel({ id: traveller, managesOrganisation: false }, late);
    expect(refused.error).toBeInstanceOf(BookingNotConfirmed);
    expect(request.toSnapshot().status).toBe('requested');
    expect(request.pullDomainEvents()).toEqual([]);
  });

  it('is withdrawn once only: a second cancellation is refused, as is one of a request declined or expired', () => {
    const request = made(onRequest);
    request.cancel({ id: traveller, managesOrganisation: false }, later);
    request.pullDomainEvents();
    const once = request.toSnapshot();
    expect(request.cancel({ id: traveller, managesOrganisation: false }, later).error).toBeInstanceOf(
      BookingNotConfirmed,
    );
    expect(request.toSnapshot()).toEqual(once);
    expect(request.pullDomainEvents()).toEqual([]);

    const declined = made(onRequest);
    declined.decline({ id: host, managesOrganisation: false }, at);
    expect(declined.cancel({ id: traveller, managesOrganisation: false }, later).error).toBeInstanceOf(
      BookingNotConfirmed,
    );

    const expired = made(onRequest);
    expired.expire(new Date(at.getTime() + DAY * 1000));
    expect(expired.cancel({ id: traveller, managesOrganisation: false }, later).error).toBeInstanceOf(
      BookingNotConfirmed,
    );
  });

  it('is decided by the host no more once withdrawn', () => {
    const request = made(onRequest);
    request.cancel({ id: traveller, managesOrganisation: false }, later);
    expect(request.decline({ id: host, managesOrganisation: false }, later).error).toBeInstanceOf(BookingNotRequested);
    expect(request.accept({ id: host, managesOrganisation: false }, later, PAY).error).toBeInstanceOf(
      BookingNotRequested,
    );
  });
});

describe('A confirmed booking is cancelled by the platform when its host is suspended (request 66)', () => {
  const confirmed = () => made(instant);

  it('is cancelled by the platform, refunding the whole total, and nobody is named in its history', () => {
    const booking = confirmed();
    booking.pullDomainEvents();
    expect(booking.cancelByPlatform(at).isSuccess()).toBe(true);

    expect(booking.toSnapshot()).toMatchObject({
      status: 'cancelled',
      cancellation: { by: 'platform', at: at.toISOString(), refundable: 35000 },
    });
    expect(booking.changes().at(-1)).toEqual({ status: 'cancelled', by: null, at: at.toISOString() });
  });

  it('records one cancellation that says who was cancelled and when, for both parties to be told of it', () => {
    const booking = confirmed();
    booking.pullDomainEvents();
    booking.cancelByPlatform(at);
    const [event] = booking.pullDomainEvents();
    expect(event.constructor.name).toBe('BookingCancelledEvent');
    expect(event.payload).toEqual({
      bookingId: booking.id,
      listingId: listing.id,
      travellerId: traveller.value,
      hostId: 'host-1',
      checkIn: '2027-03-02',
      checkOut: '2027-03-05',
      by: 'platform',
      refundable: 35000,
      cancelledAt: at.toISOString(),
    });
  });

  it('is cancelled once only, and a request still waiting is refused', () => {
    const booking = confirmed();
    booking.cancelByPlatform(at);
    const once = booking.toSnapshot();
    expect(booking.cancelByPlatform(at).error).toBeInstanceOf(BookingNotConfirmed);
    expect(booking.toSnapshot()).toEqual(once);
    expect(made(onRequest).cancelByPlatform(at).error).toBeInstanceOf(BookingNotConfirmed);
  });
});

describe("A change of a confirmed booking's dates", () => {
  const stranger = new Id('stranger-1');
  const confirmed = () => made(instant);
  const later = (checkIn: string, checkOut: string) =>
    Quote.create({
      listing,
      traveller,
      stay: QuoteStay.create({ checkIn, checkOut, guests: 2 }).data as QuoteStay,
      nightsFree: true,
      prices: [{ label: 'Nights', for: 'host', amount: 30000 }],
      nightlyPrices: [{ date: '2027-03-10', price: 30000 }],
      ttlSeconds: 1800,
      at: quotedAt,
    }).data as Quote;

  it('moves the stay to the new dates, replaces its lines, and keeps its policy and house rules', () => {
    const booking = confirmed();
    const before = booking.toSnapshot();
    const moved = later('2027-03-10', '2027-03-12');

    expect(
      booking
        .changeDates({
          by: traveller,
          checkIn: '2027-03-10',
          checkOut: '2027-03-12',
          lines: moved.lines,
          nightlyPrices: moved.nightlyPrices,
          at,
        })
        .isSuccess(),
    ).toBe(true);

    const after = booking.toSnapshot();
    expect(after.checkIn).toBe('2027-03-10');
    expect(after.checkOut).toBe('2027-03-12');
    expect(after.lines).toEqual(moved.lines);
    expect(booking.total).toBe(moved.lines.reduce((sum, line) => sum + line.amount, 0));
    expect(after.cancellationPolicy).toBe(before.cancellationPolicy);
    expect(after.houseRules).toEqual(before.houseRules);
    expect(after.status).toBe('confirmed');
    expect(after.version).toBe(before.version);
  });

  it('records BookingDatesChanged, and a changed step of the history made by the traveller', () => {
    const booking = confirmed();
    booking.pullDomainEvents();
    booking.changeDates({
      by: traveller,
      checkIn: '2027-03-10',
      checkOut: '2027-03-12',
      lines: later('2027-03-10', '2027-03-12').lines,
      nightlyPrices: [],
      at,
    });
    expect(booking.pullDomainEvents().map(event => event.constructor.name)).toEqual(['BookingDatesChangedEvent']);
    expect(booking.changes().at(-1)).toEqual({ status: 'changed', by: traveller.value, at: at.toISOString() });
  });

  it('is refused for anyone but the traveller who made it, and changes nothing', () => {
    const booking = confirmed();
    booking.pullDomainEvents();
    const once = booking.toSnapshot();
    const moved = later('2027-03-10', '2027-03-12').lines;
    expect(
      booking.changeDates({
        by: host,
        checkIn: '2027-03-10',
        checkOut: '2027-03-12',
        lines: moved,
        nightlyPrices: [],
        at,
      }).error,
    ).toBeInstanceOf(NotTheBookingTraveller);
    expect(
      booking.changeDates({
        by: stranger,
        checkIn: '2027-03-10',
        checkOut: '2027-03-12',
        lines: moved,
        nightlyPrices: [],
        at,
      }).error,
    ).toBeInstanceOf(NotTheBookingTraveller);
    expect(booking.toSnapshot()).toEqual(once);
    expect(booking.pullDomainEvents()).toEqual([]);
  });

  it('is refused for a request still waiting for its host, and for a booking cancelled', () => {
    const request = made(onRequest);
    expect(
      request.changeDates({
        by: traveller,
        checkIn: '2027-03-10',
        checkOut: '2027-03-12',
        lines: [],
        nightlyPrices: [],
        at,
      }).error,
    ).toBeInstanceOf(BookingDatesNotChangeable);

    const cancelled = confirmed();
    cancelled.cancel({ id: traveller, managesOrganisation: false }, at);
    expect(
      cancelled.changeDates({
        by: traveller,
        checkIn: '2027-03-10',
        checkOut: '2027-03-12',
        lines: [],
        nightlyPrices: [],
        at,
      }).error,
    ).toBeInstanceOf(BookingDatesNotChangeable);
  });
});

describe('arrivalSettledBy', () => {
  it('is the arrival time plus the 24 hours after which an arrival is presumed (ADR 121)', () => {
    expect(arrivalSettledBy(new Date('2027-03-02T14:00:00.000Z')).toISOString()).toBe('2027-03-03T14:00:00.000Z');
  });
});
