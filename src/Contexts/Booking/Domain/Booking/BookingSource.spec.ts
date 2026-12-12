import { Id } from '@Architecture/Domain';

import { Quote, QuotedListing } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';

import { Booking, BookedListing } from './Booking';
import { BookingSource } from './BookingSource';
import { BookingSourcesYear } from './BookingSourcesYear';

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
  touristTax: 0,
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
  arrivalDays: {
    checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
    checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
  },
};
const at = new Date('2027-03-01T10:10:00Z');
const quote = (): Quote =>
  Quote.create({
    listing,
    traveller,
    stay: QuoteStay.create({ checkIn: '2027-03-02', checkOut: '2027-03-05', guests: 2 }).data as QuoteStay,
    nightsFree: true,
    prices: [{ label: 'Nights', for: 'host', amount: 30000 }],
    nightlyPrices: [{ date: '2027-03-02', price: 30000 }],
    ttlSeconds: 1800,
    at: new Date('2027-03-01T10:00:00Z'),
  }).data as Quote;

const booked = (bookedListing: BookedListing, source?: BookingSource) =>
  Booking.book({
    quote: quote(),
    listing: bookedListing,
    traveller,
    at,
    requestTtlSeconds: 86400,
    paymentTtlSeconds: 3600,
    ...(source ? { source } : {}),
  }).data as Booking;

describe('BookingSource (the direct-channel storm)', () => {
  it.each(['hostPage', 'widget', 'search', 'link'])('takes %s as a client says it', raw => {
    const said = BookingSource.said(raw);
    expect(said.isSuccess() && said.data.value).toBe(raw);
  });

  it('reads a booking that says nothing as a link’s', () => {
    expect(BookingSource.said(undefined).data?.value).toBe('link');
    expect(BookingSource.said(null).data?.value).toBe('link');
  });

  it.each(['assistant', 'Search', 'facebook', '', 3])('refuses %p as UnknownBookingSource', raw => {
    const said = BookingSource.said(raw);
    expect(said.isFailure() && said.error.type).toBe('UnknownBookingSource');
  });

  it('is kept with a booking confirmed at once and with a request alike, and changes nothing else of it', () => {
    const instant = booked({ ...listing, bookingMode: 'instant' }, BookingSource.said('widget').data!);
    const request = booked({ ...listing, bookingMode: 'request' }, BookingSource.assistant());
    const plain = booked({ ...listing, bookingMode: 'instant' });

    expect(instant.source).toBe('widget');
    expect(request.source).toBe('assistant');
    expect(plain.source).toBe('link');
    expect(instant.toSnapshot().lines).toEqual(plain.toSnapshot().lines);
    expect([instant, plain, request].map(each => each.toSnapshot().status)).toEqual([
      'confirmed',
      'confirmed',
      'requested',
    ]);
  });

  it('is read back from storage, a booking stored before sources as a link’s, and refuses an unknown one by throwing', () => {
    const snapshot = booked({ ...listing, bookingMode: 'instant' }, BookingSource.said('search').data!).toSnapshot();

    expect(Booking.fromSnapshot(snapshot).source).toBe('search');
    expect(Booking.fromSnapshot({ ...snapshot, source: undefined }).source).toBe('link');
    expect(() => Booking.fromSnapshot({ ...snapshot, source: 'facebook' as never })).toThrow();
  });
});

describe('BookingSourcesYear', () => {
  it('runs from the year’s first day to the next year’s', () => {
    const year = BookingSourcesYear.create('2026').data!;
    expect([year.firstDay, year.nextYearsFirstDay]).toEqual(['2026-01-01', '2027-01-01']);
  });

  it.each(['26', '2026-01', 'abcd', '0999', '9999', 2026, undefined])(
    'refuses %p as InvalidBookingSourcesYear',
    raw => {
      const year = BookingSourcesYear.create(raw);
      expect(year.isFailure() && year.error.type).toBe('InvalidBookingSourcesYear');
    },
  );
});
