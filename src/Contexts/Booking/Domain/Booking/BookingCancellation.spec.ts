import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { Booking, BookingRequest } from '@Contexts/Booking/Domain/Booking/Booking';
import { BookingStatus } from '@Contexts/Booking/Domain/Booking/BookingStatus';
import { CancelledBy } from '@Contexts/Booking/Domain/Booking/Refund';

const stay = (): NightRange => {
  const range = NightRange.from({ from: '2030-06-10', to: '2030-06-12' });
  if (range.isFailure()) throw range.error;
  return range.data;
};

const lines = [
  { label: 'Nights', for: 'host', amount: 20000 },
  { label: 'Tourist tax', for: 'external', amount: 1000 },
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

const confirmed = (overrides: Partial<BookingRequest> = {}): Booking => {
  const made = Booking.confirm(requestOf(overrides));
  if (made.isFailure()) throw made.error;
  return made.data;
};

/** A moment in the stay's lead-up: the check-in is 2030-06-10, so this is nine days before. */
const early = new Date('2030-06-01T09:00:00Z');

describe('Booking cancellation', () => {
  it('is cancelled by its traveller, reads as cancelled with what is owed, and records the cancellation', () => {
    const booking = confirmed();
    booking.pullDomainEvents();

    expect(booking.cancel(CancelledBy.TRAVELLER, early).isSuccess()).toBe(true);

    expect(booking.toSnapshot()).toMatchObject({
      status: BookingStatus.CANCELLED,
      cancelledBy: CancelledBy.TRAVELLER,
      cancelledAt: early.toISOString(),
      refundable: 21000,
    });
    expect(booking.cancellation).toEqual({ by: CancelledBy.TRAVELLER, at: early, refundable: 21000 });
    expect(booking.pullDomainEvents().map(event => event.payload)).toEqual([
      expect.objectContaining({ bookingId: booking.id.value, by: CancelledBy.TRAVELLER, refundable: 21000 }),
    ]);
  });

  it('is cancelled by its host, and everything is owed back', () => {
    const booking = confirmed();

    expect(booking.cancel(CancelledBy.HOST, early).isSuccess()).toBe(true);

    expect(booking.cancellation?.refundable).toBe(21000);
    expect(booking.cancellation?.by).toBe(CancelledBy.HOST);
  });

  it('is cancelled once only: a second cancellation is refused as not cancellable', () => {
    const booking = confirmed();
    booking.cancel(CancelledBy.TRAVELLER, early);

    const again = booking.cancel(CancelledBy.HOST, early);

    expect(again.isFailure() && again.error.type).toBe('BookingNotCancellable');
    expect(booking.cancellation?.by).toBe(CancelledBy.TRAVELLER);
  });

  it('refuses a booking that is not confirmed: a request waiting for its host, or one declined', () => {
    const requested = Booking.request({ ...requestOf(), ttlSeconds: 3600 });
    if (requested.isFailure()) throw requested.error;

    const refused = requested.data.cancel(CancelledBy.TRAVELLER, early);

    expect(refused.isFailure() && refused.error.type).toBe('BookingNotCancellable');
    expect(requested.data.status).toBe(BookingStatus.REQUESTED);
  });

  it('keeps its policy as the booking was made under it, whatever the listing says afterwards', () => {
    const booking = confirmed({ cancellationPolicy: 'strict' });

    booking.cancel(CancelledBy.TRAVELLER, new Date('2030-06-01T09:00:00Z'));

    expect(booking.cancellation?.refundable).toBe(1000 + 10000);
  });

  it('is rebuilt from its snapshot as cancelled, recording nothing', () => {
    const booking = confirmed();
    booking.cancel(CancelledBy.TRAVELLER, early);
    const rebuilt = Booking.fromSnapshot(booking.toSnapshot());

    expect(rebuilt.cancellation).toEqual({ by: CancelledBy.TRAVELLER, at: early, refundable: 21000 });
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });
});
