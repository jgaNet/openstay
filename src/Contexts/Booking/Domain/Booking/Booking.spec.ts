import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { Booking, BookingRequest } from '@Contexts/Booking/Domain/Booking/Booking';

const stay = (): NightRange => {
  const range = NightRange.from({ from: '2030-06-01', to: '2030-06-03' });
  if (range.isFailure()) throw range.error;
  return range.data;
};

const lines = [
  { label: 'Nights', for: 'host', amount: 20000 },
  { label: 'Cleaning fee', for: 'host', amount: 2500 },
  { label: 'Tourist tax', for: 'external', amount: 800 },
  { label: 'OpenStay share', for: 'platform', amount: 0 },
];

const requestOf = (overrides: Partial<BookingRequest> = {}): BookingRequest => ({
  quoteId: 'quote-1',
  listingId: 'listing-1',
  hostId: 'host-1',
  travellerId: 'traveller-1',
  stay: stay(),
  guests: 2,
  lines,
  nightlyPrices: [],
  cancellationPolicy: 'moderate',
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  quoteValidUntil: new Date('2030-05-01T10:30:00Z'),
  listingPublished: true,
  at: new Date('2030-05-01T10:00:00Z'),
  ...overrides,
});

describe('Booking', () => {
  it('confirms a booking of a valid quote, keeps its lines and policy, and records its confirmation', () => {
    const booked = Booking.confirm(requestOf());
    expect(booked.isFailure()).toBe(false);
    if (booked.isFailure()) return;

    expect(booked.data.toSnapshot()).toMatchObject({
      quoteId: 'quote-1',
      listingId: 'listing-1',
      hostId: 'host-1',
      travellerId: 'traveller-1',
      checkIn: '2030-06-01',
      checkOut: '2030-06-03',
      guests: 2,
      lines,
      total: 23300,
      cancellationPolicy: 'moderate',
      houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
      version: 0,
    });
    expect(booked.data.toSnapshot().idempotencyKey).toBeUndefined();
  });

  it('refuses a listing that is not published, and a quote that is no longer valid', () => {
    const unpublished = Booking.confirm(requestOf({ listingPublished: false }));
    expect(unpublished.isFailure() && unpublished.error.type).toBe('ListingNotPublished');

    const expired = Booking.confirm(requestOf({ at: new Date('2030-05-01T10:30:00Z') }));
    expect(expired.isFailure() && expired.error.type).toBe('QuoteExpired');
  });

  it('refuses an Idempotency-Key that is blank or longer than 255 characters', () => {
    const blank = Booking.confirm(requestOf({ idempotencyKey: '   ' }));
    expect(blank.isFailure() && blank.error.type).toBe('IdempotencyKeyInvalid');

    const long = Booking.confirm(requestOf({ idempotencyKey: 'k'.repeat(256) }));
    expect(long.isFailure() && long.error.type).toBe('IdempotencyKeyInvalid');

    const usable = Booking.confirm(requestOf({ idempotencyKey: 'order-42' }));
    expect(usable.isFailure()).toBe(false);
  });

  it('is rebuilt from its snapshot as it was stored, and records nothing', () => {
    const booked = Booking.confirm(requestOf({ idempotencyKey: 'order-42' }));
    if (booked.isFailure()) throw booked.error;
    const snapshot = { ...booked.data.toSnapshot(), version: 1 };

    const rebuilt = Booking.fromSnapshot(snapshot);
    expect(rebuilt.toSnapshot()).toEqual(snapshot);
  });

  it('keeps the nightly prices of its quote, in date order', () => {
    const nightlyPrices = [
      { night: '2030-06-01', nightlyPrice: 10000 },
      { night: '2030-06-02', nightlyPrice: 15000 },
    ];
    const booking = Booking.confirm(requestOf({ nightlyPrices }));

    expect(booking.data!.toSnapshot().nightlyPrices).toEqual([
      { date: '2030-06-01', price: 10000 },
      { date: '2030-06-02', price: 15000 },
    ]);
  });
});
