import { Id } from '@Architecture/Domain';

import { Booking } from '@Contexts/Booking/Domain/Booking/Booking';
import { ListingNotPublished, QuoteExpired } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { BookingConfirmedEvent } from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';
import { StayBooking } from '@Contexts/Booking/Domain/Booking/StayBooking';
import { NightsTakenEvent } from '@Contexts/Booking/Domain/Calendar/Events/CalendarEvents';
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
    new StayBooking().book({ traveller: by, quote, listing, calendar, now: at, idempotencyKey: 'key' });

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
      { night: '2026-06-01', bookingId: booking._id.value },
      { night: '2026-06-02', bookingId: booking._id.value },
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
    const suspended = Booking.confirm({ quote: quoteOf(), listing: { ...listing, status: 'suspended' }, now });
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
});
