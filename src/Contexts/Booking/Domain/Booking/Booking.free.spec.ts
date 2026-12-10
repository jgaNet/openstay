import { Id } from '@Architecture/Domain';

import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { Quote, QuotedListing } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';
import { totalOf } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

import { Booking, BookedListing } from './Booking';

/**
 * A free stay (the free-hosting storm): it costs nothing, line by line; it is no longer than its host takes one; it is asked for with
 * an introduction; it never lapses unpaid, and is settled as a paid one is; its nights count towards no city's cap.
 */
const quotedAt = new Date('2027-03-01T10:00:00Z');
const at = new Date('2027-03-01T10:10:00Z');
const traveller = new Id('traveller-1');
const host = new Id('host-1');
const asHost = { id: host, managesOrganisation: false };
const listing: QuotedListing = {
  id: 'listing-1',
  hostId: 'host-1',
  city: 'Lisbon',
  status: 'published',
  capacity: 2,
  nightlyPrice: 0,
  cleaningFee: 2000,
  cancellationPolicy: 'strict',
  minNights: 1,
  maxNights: 30,
  touristTax: 500,
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
  arrivalDays: {
    checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
    checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
  },
  free: true,
  freeMaxNights: 3,
};
const onRequest: BookedListing = { ...listing, bookingMode: 'request', free: true };
const asksACard: BookedListing = { ...onRequest, freeCardRequired: true };
const stay = (checkOut = '2027-03-05') =>
  QuoteStay.create({ checkIn: '2027-03-02', checkOut, guests: 2 }).data as QuoteStay;
const quote = (checkOut?: string) =>
  Quote.create({
    listing,
    traveller,
    stay: stay(checkOut),
    nightsFree: true,
    prices: [],
    nightlyPrices: [],
    ttlSeconds: 1800,
    at: quotedAt,
  });
const book = (introduction?: unknown, cardVerified = false, at_ = onRequest) =>
  Booking.book({
    quote: quote().data as Quote,
    listing: at_,
    traveller,
    at,
    requestTtlSeconds: 86400,
    paymentTtlSeconds: 3600,
    introduction,
    cardVerified,
  });
const accepted = (): Booking => {
  const booking = book('Hello, I am Ana, walking the coast.').data as Booking;
  booking.accept(asHost, new Date(at.getTime() + 1000), 3600);
  return booking;
};

describe('A free stay', () => {
  it('costs nothing: its nights, its cleaning, its tourist tax and the platform’s share are all 0', () => {
    const quoted = quote().data as Quote;

    expect(quoted.lines.map(line => line.amount)).toEqual([0, 0, 0, 0]);
    expect(totalOf(quoted.lines)).toBe(0);
  });

  it('is no longer than its host takes one: refused with FreeStayTooLong past it', () => {
    expect(quote('2027-03-05').isSuccess()).toBe(true);
    expect(quote('2027-03-06').error?.type).toBe('FreeStayTooLong');
  });

  it('is asked for with an introduction, kept trimmed: IntroductionMissing without one, IntroductionTooLong past 2000 characters', () => {
    expect(book().error?.type).toBe('IntroductionMissing');
    expect(book('   ').error?.type).toBe('IntroductionMissing');
    expect(book('a'.repeat(2001)).error?.type).toBe('IntroductionTooLong');
    expect((book('  Hello, I am Ana.  ').data as Booking).introduction).toBe('Hello, I am Ana.');
  });

  it('needs a card verified at the provider, never charged, only when its host asks for one: CardNotVerified otherwise', () => {
    expect(book('Hello, I am Ana.', false).isSuccess()).toBe(true);
    expect(book('Hello, I am Ana.', false, asksACard).error?.type).toBe('CardNotVerified');
    expect(book('Hello, I am Ana.', true, asksACard).isSuccess()).toBe(true);
  });

  it('owes nothing once accepted: no payment deadline, never lapsed, and settled as a paid stay is', () => {
    const booking = accepted();

    expect(booking.dueBy).toBeNull();
    expect(booking.owesNothing).toBe(true);
    expect(booking.settled).toBe(true);
    expect(booking.lapse(new Date('2027-03-10T00:00:00Z')).error?.type).toBe('BookingIsPaid');
    expect(
      booking.dueArrivalInstructions(new Date('2027-03-01T00:00:00Z'), {
        arrivesAt: new Date('2027-03-02T15:00:00Z'),
        timeZone: 'Europe/Lisbon',
        instructions: 'Ring twice',
      }),
    ).toBe(true);
  });

  it('is cancelled by either side at any time, with nothing to refund', () => {
    const byTraveller = accepted();
    expect(byTraveller.cancel({ id: traveller, managesOrganisation: false }, at).isSuccess()).toBe(true);
    expect(byTraveller.toSnapshot().cancellation?.refundable).toBe(0);

    const byHost = accepted();
    expect(byHost.cancel(asHost, at).isSuccess()).toBe(true);
    expect(byHost.toSnapshot().cancellation?.refundable).toBe(0);
  });
});

describe('A free stay’s nights on the calendar', () => {
  const nights = ['2027-03-02', '2027-03-03', '2027-03-04'];

  it('count towards no city’s cap, taken or kept, while a let’s nights do', () => {
    const calendar = ListingCalendar.create({ listingId: 'listing-1', hostId: host });

    expect(calendar.take(new Id('free-1'), nights, { at, nightCap: 1, uncapped: true }).isSuccess()).toBe(true);
    expect(calendar.confirmedNightsIn('2027')).toBe(0);

    const held = calendar.take(new Id('free-2'), ['2027-04-02', '2027-04-03'], {
      at,
      heldUntil: new Date('2027-03-02T10:00:00Z'),
      uncapped: true,
    });
    expect(held.isSuccess()).toBe(true);
    expect(calendar.keep(new Id('free-2'), at, 1).isSuccess()).toBe(true);
    expect(calendar.confirmedNightsIn('2027')).toBe(0);

    expect(calendar.take(new Id('let-1'), ['2027-05-02', '2027-05-03'], { at, nightCap: 1 }).error?.type).toBe(
      'NightCapReached',
    );
    expect(ListingCalendar.fromSnapshot(calendar.toSnapshot()).confirmedNightsIn('2027')).toBe(0);
  });
});
