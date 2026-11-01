import { Id } from '@Architecture/Domain';

import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';
import {
  BookingNotConfirmed,
  ListingNotPublished,
  NotABookingParty,
  NotTheBookingHost,
  QuoteExpired,
  RequestExpired,
  RequestNotWaiting,
} from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import {
  BookingCancelledEvent,
  BookingConfirmedEvent,
  BookingRequestAcceptedEvent,
  BookingRequestedEvent,
  BookingRequestExpiredEvent,
} from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';
import { refundableOf } from '@Contexts/Booking/Domain/Booking/Refundable';
import { StayBooking } from '@Contexts/Booking/Domain/Booking/StayBooking';
import { NightsReleasedEvent, NightsTakenEvent } from '@Contexts/Booking/Domain/Calendar/Events/CalendarEvents';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { NightsBooked } from '@Contexts/Booking/Domain/Calendar/CalendarExceptions';
import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';
import { NightsNotAvailable } from '@Contexts/Booking/Domain/Quote/QuoteExceptions';
import { Stay } from '@Contexts/Booking/Domain/Search/Stay';

describe('Booking', () => {
  const host = Id.generate();
  const traveller = Id.generate();
  const now = new Date('2026-05-01T10:00:00Z');
  const listing = {
    id: 'listing',
    hostId: host.value,
    status: 'published',
    capacity: 4,
    minNights: 1,
    maxNights: 30,
    nightlyPrice: 10000,
    cleaningFee: 2500,
    touristTax: 100,
    cancellationPolicy: 'moderate',
    bookingMode: 'instant' as 'instant' | 'request',
  };
  const quoteOf = (by = traveller) =>
    Quote.give({
      traveller: by,
      listing,
      stay: Stay.create('2026-06-01', '2026-06-03').data!,
      guests: 2,
      takenNights: [],
      validFor: 1800,
      now,
    }).data!;
  const book = (calendar = ListingCalendar.open('listing'), at = now, by = traveller, quote = quoteOf()) =>
    new StayBooking().book({
      traveller: by,
      quote,
      listing,
      calendar,
      now: at,
      idempotencyKey: 'key',
      requestTtlSeconds: 86400,
    });

  it('is confirmed with everything its quote showed, and the calendar takes its nights for it', () => {
    const quote = quoteOf();
    const calendar = ListingCalendar.open('listing');
    const booking = book(calendar, now, traveller, quote).data!;
    expect(booking.toSnapshot()).toMatchObject({
      quoteId: quote._id.value,
      travellerId: traveller.value,
      hostId: host.value,
      checkIn: '2026-06-01',
      checkOut: '2026-06-03',
      lines: quote.lines,
      cancellationPolicy: 'moderate',
      status: 'confirmed',
      idempotencyKey: 'key',
    });
    expect(booking.total).toBe(quote.total);
    const [confirmed] = booking.pullDomainEvents();
    expect(confirmed).toBeInstanceOf(BookingConfirmedEvent);
    expect(calendar.booked).toEqual([
      { night: '2026-06-01', bookingId: booking._id.value, heldUntil: null },
      { night: '2026-06-02', bookingId: booking._id.value, heldUntil: null },
    ]);
    const [taken] = calendar.pullDomainEvents();
    expect(taken).toBeInstanceOf(NightsTakenEvent);
    expect(taken.payload).toEqual({
      listingId: 'listing',
      bookingId: booking._id.value,
      nights: ['2026-06-01', '2026-06-02'],
    });
  });

  it('is refused once the quote is no longer valid, for a listing no longer published, for someone else', () => {
    expect(book(undefined, new Date(now.getTime() + 1801 * 1000)).error).toBeInstanceOf(QuoteExpired);
    const suspended = Booking.book({
      quote: quoteOf(),
      listing: { ...listing, status: 'suspended' },
      requestTtlSeconds: 86400,
      now,
    });
    expect(suspended.error).toBeInstanceOf(ListingNotPublished);
    expect(book(undefined, now, Id.generate()).error?.type).toBe('NotFound');
  });

  it('never takes a night twice, nor one the host blocked, and the host cannot block a booked one', () => {
    const calendar = ListingCalendar.open('listing');
    expect(book(calendar).isSuccess()).toBe(true);
    calendar.pullDomainEvents();
    expect(book(calendar).error).toBeInstanceOf(NightsNotAvailable);
    expect(calendar.pullDomainEvents()).toEqual([]);
    expect(calendar.block({ from: '2026-06-02', to: '2026-06-04' }, host, host).error).toBeInstanceOf(NightsBooked);

    const blocked = ListingCalendar.open('listing');
    blocked.block({ from: '2026-06-02', to: '2026-06-03' }, host, host);
    expect(book(blocked).error).toBeInstanceOf(NightsNotAvailable);
  });

  it('round-trips through its snapshot, recording nothing, and throws on a corrupted one', () => {
    const booking = book().data!;
    const rebuilt = Booking.fromSnapshot(booking.toSnapshot());
    expect(rebuilt.toSnapshot()).toEqual(booking.toSnapshot());
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    expect(() => Booking.fromSnapshot({ ...booking.toSnapshot(), checkIn: 'soon' })).toThrow();

    const calendar = ListingCalendar.open('listing');
    calendar.take(['2026-06-01'], booking._id.value);
    expect(ListingCalendar.fromSnapshot(calendar.toSnapshot()).booked).toEqual(calendar.booked);
  });

  describe('at a listing booked on request', () => {
    const later = (seconds: number) => new Date(now.getTime() + seconds * 1000);
    const request = (calendar = ListingCalendar.open('listing')) =>
      new StayBooking().book({
        traveller,
        quote: quoteOf(),
        listing: { ...listing, bookingMode: 'request' },
        calendar,
        now,
        requestTtlSeconds: 86400,
      }).data!;

    it('is a request that holds its nights until it expires', () => {
      const calendar = ListingCalendar.open('listing');
      const booking = request(calendar);
      expect(booking.status).toBe('requested');
      expect(booking.expiresAt).toEqual(later(86400));
      expect(booking.pullDomainEvents()[0]).toBeInstanceOf(BookingRequestedEvent);
      expect(book(calendar).error).toBeInstanceOf(NightsNotAvailable);
      expect(calendar.block({ from: '2026-06-01', to: '2026-06-02' }, host, host, now).error).toBeInstanceOf(
        NightsBooked,
      );
      // Past its time, the nights are free again, whether or not anyone wrote it down.
      expect(calendar.take(booking.nights, 'another', { now: later(86400) }).isSuccess()).toBe(true);
    });

    it('is accepted or declined by its host only, and only while it waits', () => {
      const booking = request();
      expect(booking.accept(traveller, now).error).toBeInstanceOf(NotTheBookingHost);
      expect(booking.accept(host, later(86400)).error).toBeInstanceOf(RequestExpired);
      expect(booking.accept(host, now).isSuccess()).toBe(true);
      expect(booking.status).toBe('confirmed');
      expect(booking.pullDomainEvents().map(event => event.constructor)).toEqual([
        BookingRequestedEvent,
        BookingRequestAcceptedEvent,
      ]);
      expect(booking.decline(host, now).error).toBeInstanceOf(RequestNotWaiting);

      const declined = request();
      expect(declined.decline(host, now).isSuccess()).toBe(true);
      expect(declined.status).toBe('declined');
    });

    it('frees its nights when declined or expired, and keeps them when accepted', () => {
      const calendar = ListingCalendar.open('listing');
      const booking = request(calendar);
      calendar.pullDomainEvents();
      expect(calendar.keep(booking.nights, booking._id.value).isSuccess()).toBe(true);
      expect(calendar.booked.every(({ heldUntil }) => heldUntil === null)).toBe(true);

      const other = ListingCalendar.open('listing');
      const declined = request(other);
      other.pullDomainEvents();
      other.release(declined._id.value);
      expect(other.booked).toEqual([]);
      expect(other.pullDomainEvents()[0]).toBeInstanceOf(NightsReleasedEvent);
    });

    it('is expired by nobody once its time has passed, and not before', () => {
      const booking = request();
      expect(booking.expire(later(10)).error).toBeInstanceOf(RequestNotWaiting);
      expect(booking.expire(later(86400)).isSuccess()).toBe(true);
      expect(booking.status).toBe('expired');
      expect(booking.pullDomainEvents()[1]).toBeInstanceOf(BookingRequestExpiredEvent);
      expect(Booking.fromSnapshot(booking.toSnapshot()).status).toBe('expired');
    });
  });

  describe('cancelled', () => {
    // Moderate, checking in on 2026-06-01: host lines 20000 + 2500, tourist tax 400, platform 0.
    const at = (date: string) => new Date(`${date}T23:30:00Z`);

    it('by its traveller, owes the tax and the share of the host lines its policy gives, by days before check-in', () => {
      const cases: [string, number][] = [
        ['2026-05-27', 400 + 22500],
        ['2026-05-28', 400 + 11250],
        ['2026-05-31', 400 + 11250],
        ['2026-06-01', 400],
        ['2026-06-02', 400],
      ];
      for (const [date, refundable] of cases) {
        const booking = book(ListingCalendar.open('listing')).data!;
        booking.pullDomainEvents();
        expect(booking.cancel(traveller, at(date)).isSuccess()).toBe(true);
        expect(booking.status).toBe('cancelled');
        expect(booking.cancellation).toEqual({ by: 'traveller', at: at(date).toISOString(), refundable });
        expect(booking.refund).toEqual({ amount: refundable, status: 'owed' });
        const [event] = booking.pullDomainEvents();
        expect(event).toBeInstanceOf(BookingCancelledEvent);
        expect(event.payload).toMatchObject({ cancelledBy: 'traveller', refundable, total: 22900 });
      }
    });

    it('by its host, owes everything, whenever it is', () => {
      const booking = book().data!;
      expect(booking.cancel(host, at('2026-06-01')).isSuccess()).toBe(true);
      expect(booking.cancellation).toMatchObject({ by: 'host', refundable: 22900 });
      expect(booking.refund).toEqual({ amount: 22900, status: 'owed' });
    });

    it('is refused to anyone else, for a booking not confirmed, and a second time', () => {
      const booking = book().data!;
      expect(booking.cancel(Id.generate(), now).error).toBeInstanceOf(NotABookingParty);
      expect(booking.cancel(traveller, now).isSuccess()).toBe(true);
      expect(booking.cancel(host, now).error).toBeInstanceOf(BookingNotConfirmed);
      listing.bookingMode = 'request';
      const requested = book().data!;
      listing.bookingMode = 'instant';
      expect(requested.cancel(traveller, now).error).toBeInstanceOf(BookingNotConfirmed);
    });

    it('round-trips through its snapshot, and keeps the policy it was made under', () => {
      const booking = book().data!;
      booking.cancel(traveller, at('2026-05-30'));
      const rebuilt = Booking.fromSnapshot(booking.toSnapshot());
      expect(rebuilt.status).toBe('cancelled');
      expect(rebuilt.cancellationPolicy).toBe('moderate');
      expect(rebuilt.refund).toEqual({ amount: 11650, status: 'owed' });
      expect(rebuilt.pullDomainEvents()).toEqual([]);
      expect(() => Booking.fromSnapshot({ ...booking.toSnapshot(), refund: null })).toThrow();
    });
  });

  describe('what is refundable', () => {
    const lines = [
      { label: 'Nights', for: 'host' as const, amount: 10001 },
      { label: 'Cleaning fee', for: 'host' as const, amount: 2000 },
      { label: 'Tourist tax', for: 'external' as const, amount: 300 },
      { label: 'Platform fee', for: 'platform' as const, amount: 0 },
    ];
    const refundable = (policy: string, today: string, by: 'traveller' | 'host' = 'traveller') =>
      refundableOf({ lines, policy, by, checkIn: '2026-06-10', now: new Date(`${today}T12:00:00Z`) });

    it('follows the policy: a half is rounded down to the cent, the tax is always refunded', () => {
      expect(refundable('flexible', '2026-06-09')).toBe(12301);
      expect(refundable('flexible', '2026-06-10')).toBe(300);
      expect(refundable('moderate', '2026-06-05')).toBe(12301);
      expect(refundable('moderate', '2026-06-06')).toBe(300 + 6000);
      expect(refundable('moderate', '2026-06-09')).toBe(300 + 6000);
      expect(refundable('moderate', '2026-06-10')).toBe(300);
      expect(refundable('strict', '2026-06-03')).toBe(300 + 6000);
      expect(refundable('strict', '2026-06-04')).toBe(300);
      expect(refundable('strict', '2026-06-11', 'host')).toBe(12301);
    });
  });

  describe('its changes of state (storm booking-history)', () => {
    const later = new Date(now.getTime() + 3600 * 1000);
    const request = () =>
      new StayBooking().book({
        traveller,
        quote: quoteOf(),
        listing: { ...listing, bookingMode: 'request' },
        calendar: ListingCalendar.open('listing'),
        now,
        requestTtlSeconds: 86400,
      }).data!;

    it('starts a booking confirmed at once with one change, made by nobody', () => {
      expect(book().data!.changes).toEqual([{ status: 'confirmed', by: null, at: now.toISOString() }]);
    });

    it('starts a request by its traveller, and adds who decided, cancelled or let it expire, in order', () => {
      const accepted = request();
      accepted.accept(host, later);
      accepted.cancel(traveller, later);
      expect(accepted.changes).toEqual([
        { status: 'requested', by: traveller.value, at: now.toISOString() },
        { status: 'confirmed', by: host.value, at: later.toISOString() },
        { status: 'cancelled', by: traveller.value, at: later.toISOString() },
      ]);
      const declined = request();
      declined.decline(host, later);
      expect(declined.changes.map(({ status, by }) => [status, by])).toEqual([
        ['requested', traveller.value],
        ['declined', host.value],
      ]);
      const expired = request();
      expired.expire(new Date(now.getTime() + 2 * 86400 * 1000));
      expect(expired.changes[1]).toEqual({ status: 'expired', by: null, at: expired.expiresAt!.toISOString() });
    });

    it('has none when rebuilt, and none from a refused behaviour', () => {
      const rebuilt = Booking.fromSnapshot(book().data!.toSnapshot());
      expect(rebuilt.changes).toEqual([]);
      rebuilt.cancel(Id.generate(), later);
      expect(rebuilt.changes).toEqual([]);
    });
  });
});
