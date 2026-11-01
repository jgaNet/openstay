import { Id } from '@Architecture/Domain';

import { Quote, QuotedListing } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';

import { Booking } from './Booking';
import { IdempotencyKey } from './IdempotencyKey';

const quotedAt = new Date('2027-03-01T10:00:00Z');
const traveller = new Id('traveller-1');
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

const quote = (): Quote =>
  Quote.create({
    listing,
    traveller,
    stay: QuoteStay.create({ checkIn: '2027-03-02', checkOut: '2027-03-05', guests: 2 }).data as QuoteStay,
    nightsFree: true,
    ttlSeconds: 1800,
    at: quotedAt,
  }).data as Quote;

const at = new Date('2027-03-01T10:10:00Z');

describe('Booking', () => {
  it('is confirmed from the traveller’s valid quote, keeps its lines and policy, and records that it is', () => {
    const result = Booking.confirm({ quote: quote(), listing, traveller, at });
    expect(result.isSuccess()).toBe(true);
    const booking = result.data as Booking;
    const s = booking.toSnapshot();
    expect(s).toMatchObject({
      listingId: 'listing-1',
      hostId: 'host-1',
      cancellationPolicy: 'flexible',
      checkIn: '2027-03-02',
    });
    expect(booking.total).toBe(35000);
    expect(s.idempotencyKey).toBeNull();
    expect(booking.pullDomainEvents().map(event => event.constructor.name)).toEqual(['BookingConfirmedEvent']);
  });

  it('keeps the key it was made with', () => {
    const key = IdempotencyKey.from('abc').data as IdempotencyKey;
    expect(
      (Booking.confirm({ quote: quote(), listing, traveller, idempotencyKey: key, at }).data as Booking).toSnapshot()
        .idempotencyKey,
    ).toBe('abc');
  });

  it('is refused for a quote of someone else, an expired quote, and a listing no longer published', () => {
    expect(Booking.confirm({ quote: quote(), listing, traveller: new Id('other'), at }).isFailure()).toBe(true);
    expect(
      Booking.confirm({ quote: quote(), listing, traveller, at: new Date('2027-03-01T10:30:00Z') }).isFailure(),
    ).toBe(true);
    expect(
      Booking.confirm({ quote: quote(), listing: { ...listing, status: 'suspended' }, traveller, at }).isFailure(),
    ).toBe(true);
  });

  it('is rebuilt from storage and records nothing', () => {
    const made = Booking.confirm({ quote: quote(), listing, traveller, at }).data as Booking;
    const rebuilt = Booking.fromSnapshot({ ...made.toSnapshot(), version: 1 });

    expect(rebuilt.toSnapshot()).toEqual({ ...made.toSnapshot(), version: 1 });
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });

  it('accepts a key of 1 to 255 characters only', () => {
    expect(IdempotencyKey.from('').isFailure()).toBe(true);
    expect(IdempotencyKey.from('x'.repeat(256)).isFailure()).toBe(true);
    expect(IdempotencyKey.from(7).isFailure()).toBe(true);
    expect(IdempotencyKey.from('x'.repeat(255)).isSuccess()).toBe(true);
  });
});
