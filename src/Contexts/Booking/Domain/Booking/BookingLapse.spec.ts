import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { Booking, BookingRequest } from '@Contexts/Booking/Domain/Booking/Booking';

const stay = (): NightRange => {
  const range = NightRange.from({ from: '2030-06-01', to: '2030-06-03' });
  if (range.isFailure()) throw range.error;
  return range.data;
};

const requestOf = (overrides: Partial<BookingRequest> = {}): BookingRequest => ({
  quoteId: 'quote-1',
  listingId: 'listing-1',
  hostId: 'host-1',
  travellerId: 'traveller-1',
  stay: stay(),
  guests: 2,
  lines: [{ label: 'Nights', for: 'host', amount: 20000 }],
  nightlyPrices: [],
  cancellationPolicy: 'moderate',
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  quoteValidUntil: new Date('2030-05-01T10:30:00Z'),
  listingPublished: true,
  at: new Date('2030-05-01T10:00:00Z'),
  ...overrides,
});

const confirmed = (overrides: Partial<BookingRequest> = {}): Booking => {
  const booked = Booking.confirm(requestOf(overrides));
  if (booked.isFailure()) throw booked.error;
  return booked.data;
};

describe('a booking nobody pays', () => {
  it('owes its payment an hour after its confirmation unless told otherwise', () => {
    expect(confirmed().toSnapshot().paymentDueBy).toBe('2030-05-01T11:00:00.000Z');
    expect(confirmed({ paymentTtlSeconds: 60 }).toSnapshot().paymentDueBy).toBe('2030-05-01T10:01:00.000Z');
  });

  it('lapses past its deadline, by nobody, at the deadline, and records it', () => {
    const booking = confirmed({ paymentTtlSeconds: 60 });
    booking.pullDomainEvents();

    expect(booking.lapse(new Date('2030-05-01T10:00:59Z')).isFailure()).toBe(true);
    expect(booking.status).toBe('confirmed');

    expect(booking.lapse(new Date('2030-05-01T10:05:00Z')).isFailure()).toBe(false);
    expect(booking.status).toBe('lapsed');
    expect(booking.history[booking.history.length - 1]).toEqual({
      status: 'lapsed',
      by: null,
      at: new Date('2030-05-01T10:01:00Z'),
    });
  });

  it('lapses once, and is then neither cancelled nor changed', () => {
    const booking = confirmed({ paymentTtlSeconds: 60 });
    const later = new Date('2030-05-01T10:05:00Z');
    expect(booking.lapse(later).isFailure()).toBe(false);

    expect(booking.lapse(later).isFailure()).toBe(true);
    expect(booking.cancel('traveller' as never, later).isFailure()).toBe(true);
    expect(booking.canChangeDates().isFailure()).toBe(true);
  });

  it('does not lapse once paid, and a payment that comes after the lapse leaves it lapsed', () => {
    const paid = confirmed({ paymentTtlSeconds: 60 });
    paid.markPaid(new Date('2030-05-01T10:00:30Z'));
    expect(paid.lapse(new Date('2030-05-01T10:05:00Z')).isFailure()).toBe(true);
    expect(paid.status).toBe('confirmed');

    const late = confirmed({ paymentTtlSeconds: 60 });
    late.lapse(new Date('2030-05-01T10:05:00Z'));
    late.markPaid(new Date('2030-05-01T10:06:00Z'));
    expect(late.status).toBe('lapsed');
    expect(late.toSnapshot().paidAt).toBeUndefined();
  });
});
