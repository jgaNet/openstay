import { Id } from '@Architecture/Domain';

import { Quote, QuotedListing } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';
import { nightsFrom } from '@Contexts/Booking/Domain/Night';

import { Booking, BookedListing } from './Booking';

/** The conditions a booking is under, and the versions of them it keeps (ADR 28). */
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
  houseRules: { pets: true, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  discounts: { weeklyPercent: 0, monthlyPercent: 0 },
  bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
  arrivalDays: {
    checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
    checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
  },
  nightlyPrices,
};
const instant: BookedListing = { ...listing, bookingMode: 'instant' };

const quoteFor = (checkIn: string, checkOut: string): Quote =>
  Quote.create({
    listing,
    traveller,
    stay: QuoteStay.create({ checkIn, checkOut, guests: 2 }).data as QuoteStay,
    nightsFree: true,
    ttlSeconds: 1800,
    at: quotedAt,
  }).data as Quote;

const bookedAt = new Date('2027-03-01T10:10:00Z');
const bookingAt = (): Booking =>
  Booking.book({
    quote: quoteFor('2027-03-02', '2027-03-05'),
    listing: instant,
    traveller,
    at: bookedAt,
    requestTtlSeconds: 3600,
    paymentTtlSeconds: 3600,
  }).data as Booking;

describe('The conditions a booking is under', () => {
  it('begin with the first version when the booking is made: its own conditions, from when it was made, by its traveller', () => {
    const booking = bookingAt();

    expect(booking.newConditions()).toEqual([
      expect.objectContaining({
        version: 1,
        since: bookedAt.toISOString(),
        by: traveller.value,
        checkIn: '2027-03-02',
        checkOut: '2027-03-05',
        guests: 2,
        cancellationPolicy: 'flexible',
        houseRules: listing.houseRules,
      }),
    ]);
    expect(booking.toSnapshot().conditions).toEqual(booking.newConditions());
  });

  it('gain one version with each change of dates, by the traveller who changed them, and keep the earlier ones as they were', () => {
    const booking = bookingAt();
    const before = booking.toSnapshot().conditions;
    const changedAt = new Date('2027-03-03T09:00:00Z');
    const moved = quoteFor('2027-03-10', '2027-03-12');

    const changed = booking.changeDates({
      by: traveller,
      checkIn: '2027-03-10',
      checkOut: '2027-03-12',
      lines: moved.lines,
      at: changedAt,
    });
    expect(changed.isFailure()).toBe(false);

    const snapshot = booking.toSnapshot().conditions;
    expect(snapshot.map(v => [v.version, v.since, v.by, v.checkIn, v.checkOut])).toEqual([
      [1, bookedAt.toISOString(), traveller.value, '2027-03-02', '2027-03-05'],
      [2, changedAt.toISOString(), traveller.value, '2027-03-10', '2027-03-12'],
    ]);
    expect(snapshot[0]).toEqual(before[0]);
    expect(booking.newConditions().map(v => v.version)).toEqual([1, 2]);
  });

  it('are not begun by the host accepting or cancelling a booking', () => {
    const request = Booking.book({
      quote: quoteFor('2027-03-02', '2027-03-05'),
      listing: { ...listing, bookingMode: 'request' },
      traveller,
      at: bookedAt,
      requestTtlSeconds: 3600,
      paymentTtlSeconds: 3600,
    }).data as Booking;
    expect(request.accept({ id: host, managesOrganisation: false } as never, bookedAt, 3600).isFailure()).toBe(false);
    expect(request.toSnapshot().conditions.map(v => v.version)).toEqual([1]);
  });

  it('are stored once: a rebuilt booking has them all and reports none as new', () => {
    const booking = bookingAt();
    const stored = booking.toSnapshot();
    const rebuilt = Booking.fromSnapshot({ ...stored, version: 1 });

    expect(rebuilt.newConditions()).toEqual([]);
    expect(rebuilt.toSnapshot().conditions).toEqual(stored.conditions);

    rebuilt.changeDates({
      by: traveller,
      checkIn: '2027-03-10',
      checkOut: '2027-03-12',
      lines: quoteFor('2027-03-10', '2027-03-12').lines,
      at: new Date('2027-03-03T09:00:00Z'),
    });
    expect(rebuilt.newConditions().map(v => v.version)).toEqual([2]);
    expect(rebuilt.toSnapshot().conditions.map(v => v.version)).toEqual([1, 2]);
  });

  it('are copies: a version read from the booking cannot change the booking', () => {
    const booking = bookingAt();
    const [first] = booking.toSnapshot().conditions;
    first.lines[0].amount = 1;
    first.houseRules.pets = false;

    expect(booking.toSnapshot().conditions[0].lines[0].amount).not.toBe(1);
    expect(booking.toSnapshot().conditions[0].houseRules.pets).toBe(true);
  });
});
