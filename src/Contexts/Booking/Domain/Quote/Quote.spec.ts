import { Id } from '@Architecture/Domain';

import { StayQuotedEvent } from '@Contexts/Booking/Domain/Quote/Events/QuoteEvents';
import { Quote, QuotableListing } from '@Contexts/Booking/Domain/Quote/Quote';
import {
  CheckInInThePast,
  ListingNotPublished,
  NightsNotAvailable,
  OwnListing,
  StayLengthNotTaken,
  TooManyGuests,
} from '@Contexts/Booking/Domain/Quote/QuoteExceptions';
import { InvalidGuests } from '@Contexts/Booking/Domain/Search/SearchExceptions';
import { Stay } from '@Contexts/Booking/Domain/Search/Stay';

const now = new Date('2026-05-01T10:00:00Z');
const traveller = new Id('traveller');
const listing: QuotableListing = {
  id: 'listing',
  hostId: 'host',
  status: 'published',
  capacity: 4,
  minNights: 2,
  maxNights: 7,
  nightlyPrice: 10000,
  cleaningFee: 2500,
  touristTax: 150,
  cancellationPolicy: 'moderate',
};
const stay = (checkIn = '2026-05-10', checkOut = '2026-05-13') => Stay.create(checkIn, checkOut).data!;
const give = (change: Partial<Parameters<typeof Quote.give>[0]> = {}) =>
  Quote.give({ traveller, listing, stay: stay(), guests: 2, takenNights: [], validFor: 1800, now, ...change });

describe('Quote', () => {
  it('names every euro, line by line, with the platform at zero, and records the fact', () => {
    const quote = give().data!;
    expect(quote.lines).toEqual([
      { label: 'Nights', for: 'host', amount: 30000 },
      { label: 'Cleaning fee', for: 'host', amount: 2500 },
      { label: 'Tourist tax', for: 'external', amount: 900 },
      { label: 'Platform fee', for: 'platform', amount: 0 },
    ]);
    expect(quote.total).toBe(33400);
    expect(quote.cancellationPolicy).toBe('moderate');
    expect(quote.validUntil.toISOString()).toBe('2026-05-01T10:30:00.000Z');
    const [fact] = quote.pullDomainEvents();
    expect(fact).toBeInstanceOf(StayQuotedEvent);
    expect(fact.payload).toMatchObject({ quoteId: quote._id.value, travellerId: 'traveller', total: 33400 });
  });

  it('accepts a check-in today', () => {
    expect(give({ stay: stay('2026-05-01', '2026-05-03') }).isSuccess()).toBe(true);
  });

  it.each([
    ['a listing not published', { listing: { ...listing, status: 'suspended' } }, ListingNotPublished],
    ['more guests than it takes', { guests: 5 }, TooManyGuests],
    ['guests that are no number of guests', { guests: 0 }, InvalidGuests],
    ['a check-in before today', { stay: stay('2026-04-30', '2026-05-03') }, CheckInInThePast],
    ['a night that cannot be booked', { takenNights: ['2026-05-11'] }, NightsNotAvailable],
    ['a stay shorter than it takes', { stay: stay('2026-05-10', '2026-05-11') }, StayLengthNotTaken],
    ['a stay longer than it takes', { stay: stay('2026-05-10', '2026-05-18') }, StayLengthNotTaken],
    ['its own host', { traveller: new Id('host') }, OwnListing],
  ])('refuses %s', (_, change, rule) => {
    expect(give(change as Partial<Parameters<typeof Quote.give>[0]>).error).toBeInstanceOf(rule);
  });

  it('is rebuilt from its snapshot as it was given, recording nothing', () => {
    const quote = give().data!;
    const rebuilt = Quote.fromSnapshot(quote.toSnapshot());
    expect(rebuilt.toSnapshot()).toEqual(quote.toSnapshot());
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    expect(() => Quote.fromSnapshot({ ...quote.toSnapshot(), checkIn: 'never' })).toThrow();
  });
});
