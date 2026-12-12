import { Id } from '@Architecture/Domain';

import { Quote, QuotedListing, stayLines } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';
import { BookingRequestAcceptedEvent } from './BookingEvents';

import { Booking, BookedListing } from './Booking';

/**
 * An event at a venue (the event-venues storm): its guests are the people it receives, its sleepers those it sleeps, 1 to 3 days; it is
 * asked for an event the venue takes, with a message, by a traveller whose card is verified when a deposit is asked, and the deposit is
 * said with its acceptance. Its tourist tax is owed per sleeper and night.
 */
const quotedAt = new Date('2027-03-01T10:00:00Z');
const at = new Date('2027-03-01T10:10:00Z');
const traveller = new Id('traveller-1');
const host = new Id('host-1');
const asHost = { id: host, managesOrganisation: false };
const venue = { attendees: 120, sleeps: 4, eventTypes: ['wedding', 'birthday'], deposit: 100000 };
const listing: QuotedListing = {
  id: 'listing-1',
  hostId: 'host-1',
  city: 'Lisbon',
  status: 'published',
  capacity: 2,
  nightlyPrice: 40000,
  cleaningFee: 5000,
  cancellationPolicy: 'strict',
  minNights: 1,
  maxNights: 30,
  touristTax: 200,
  houseRules: { pets: false, smoking: false, events: true, checkInFrom: '10:00', checkOutBefore: '09:00' },
  bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
  arrivalDays: {
    checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
    checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
  },
  venue,
};
const booked: BookedListing = { ...listing, bookingMode: 'request' };
const stay = (raw: { checkOut?: string; guests?: number; sleepers?: number } = {}) =>
  QuoteStay.create({ checkIn: '2027-03-02', checkOut: '2027-03-03', guests: 80, sleepers: 2, ...raw });
const quote = (raw: { checkOut?: string; guests?: number; sleepers?: number } = {}) =>
  Quote.create({
    listing,
    traveller,
    stay: stay(raw).data as QuoteStay,
    nightsFree: true,
    prices: [{ label: 'Nights', for: 'host', amount: 40000 }],
    nightlyPrices: [{ date: '2027-03-02', price: 40000 }],
    ttlSeconds: 1800,
    at: quotedAt,
  });
const book = (
  over: { eventType?: unknown; introduction?: unknown; cardVerified?: boolean; listing?: BookedListing } = {},
) =>
  Booking.book({
    quote: quote().data as Quote,
    listing: over.listing ?? booked,
    traveller,
    at,
    requestTtlSeconds: 86400,
    paymentTtlSeconds: 3600,
    introduction: 'introduction' in over ? over.introduction : 'Our wedding, eighty guests.',
    cardVerified: over.cardVerified ?? true,
    eventType: 'eventType' in over ? over.eventType : 'wedding',
  });

describe('An event at a venue', () => {
  it('receives the people the venue receives, and sleeps those it sleeps', () => {
    expect(quote({ guests: 120 }).isSuccess()).toBe(true);
    expect(quote({ guests: 121 }).error?.type).toBe('TooManyAttendees');
    expect(quote({ sleepers: 5 }).error?.type).toBe('TooManySleepers');
  });

  it('lasts 1 to 3 days: refused with EventTooLong past them', () => {
    expect(quote({ checkOut: '2027-03-05' }).isSuccess()).toBe(true);
    expect(quote({ checkOut: '2027-03-06' }).error?.type).toBe('EventTooLong');
  });

  it('owes the tourist tax per sleeper and night, not per person received', () => {
    const lines = stayLines({ listing, stay: stay().data as QuoteStay, prices: [] });
    expect(lines.find(line => line.label === 'Tourist tax')?.amount).toBe(2 * 1 * 200);
  });

  it('is asked for an event the venue takes, with a message', () => {
    expect(book({ eventType: 'concert' }).error?.type).toBe('EventTypeNotTaken');
    expect(book({ eventType: undefined }).error?.type).toBe('EventTypeNotTaken');
    expect(book({ introduction: '  ' }).error?.type).toBe('IntroductionMissing');
  });

  it('is asked for by a traveller whose card is verified when the venue asks a deposit, and by anyone when it asks none', () => {
    expect(book({ cardVerified: false }).error?.type).toBe('CardNotVerified');
    expect(book({ cardVerified: false, listing: { ...booked, venue: { ...venue, deposit: 0 } } }).isSuccess()).toBe(
      true,
    );
  });

  it('keeps the event, and says its deposit when its host accepts it', () => {
    const booking = book().data as Booking;
    expect(booking.event).toEqual({ type: 'wedding', attendees: 80, sleepers: 2, deposit: 100000 });
    booking.pullDomainEvents();

    expect(booking.accept(asHost, new Date(at.getTime() + 1000), 3600).isSuccess()).toBe(true);
    const [accepted] = booking.pullDomainEvents();
    expect(accepted).toBeInstanceOf(BookingRequestAcceptedEvent);
    expect((accepted as BookingRequestAcceptedEvent).payload.deposit).toBe(100000);
    expect(Booking.fromSnapshot(booking.toSnapshot()).event).toEqual(booking.event);
  });
});
