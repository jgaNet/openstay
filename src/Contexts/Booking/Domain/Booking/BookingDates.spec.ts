import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { Booking, BookingRequest } from '@Contexts/Booking/Domain/Booking/Booking';
import { BookingStatus } from '@Contexts/Booking/Domain/Booking/BookingStatus';
import { CancelledBy } from '@Contexts/Booking/Domain/Booking/Refund';

const range = (from: string, to: string): NightRange => {
  const made = NightRange.from({ from, to });
  if (made.isFailure()) throw made.error;
  return made.data;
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
  stay: range('2030-06-10', '2030-06-12'),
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

const moment = new Date('2030-05-02T09:00:00Z');
const newLines = [{ label: 'Nights', for: 'host', amount: 30000 }];

describe('Booking dates', () => {
  it('moves a confirmed booking to a new stay, with its new lines, and keeps its policy and rules', () => {
    const booking = confirmed();
    booking.pullDomainEvents();

    const moved = booking.changeDates(
      { stay: range('2030-06-11', '2030-06-14'), lines: newLines, nightlyPrices: [] },
      moment,
    );

    expect(moved.isSuccess()).toBe(true);
    expect(booking.stay.nights).toEqual(['2030-06-11', '2030-06-12', '2030-06-13']);
    expect(booking.status).toBe(BookingStatus.CONFIRMED);
    expect(booking.toSnapshot()).toMatchObject({
      checkIn: '2030-06-11',
      checkOut: '2030-06-14',
      lines: newLines,
      total: 30000,
      cancellationPolicy: 'moderate',
      houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
    });
  });

  it('records a changed step of its history, made by its traveller, and BookingDatesChanged with the dates it had', () => {
    const booking = confirmed();
    booking.pullDomainEvents();

    booking.changeDates({ stay: range('2030-06-11', '2030-06-14'), lines: newLines, nightlyPrices: [] }, moment);

    expect(booking.history.map(step => [step.status, step.by])).toEqual([
      [BookingStatus.CONFIRMED, null],
      ['changed', 'traveller-1'],
    ]);
    expect(booking.pullDomainEvents().map(event => event.payload)).toEqual([
      expect.objectContaining({
        bookingId: booking.id.value,
        checkIn: '2030-06-11',
        checkOut: '2030-06-14',
        previousCheckIn: '2030-06-10',
        previousCheckOut: '2030-06-12',
      }),
    ]);
  });

  it('can still be cancelled after its dates changed, and the refund is worked out on the new stay', () => {
    const booking = confirmed();
    booking.changeDates({ stay: range('2030-06-11', '2030-06-14'), lines: newLines, nightlyPrices: [] }, moment);

    const cancelled = booking.cancel(CancelledBy.TRAVELLER, new Date('2030-06-01T09:00:00Z'));

    expect(cancelled.isSuccess()).toBe(true);
    expect(booking.cancellation?.refundable).toBe(30000);
  });

  it('is refused for a booking that is not confirmed: a request waiting for its host, or a cancelled booking', () => {
    const requested = Booking.request({ ...requestOf(), ttlSeconds: 3600 });
    if (requested.isFailure()) throw requested.error;
    expect(
      requested.data.changeDates(
        { stay: range('2030-06-11', '2030-06-14'), lines: newLines, nightlyPrices: [] },
        moment,
      ).error,
    ).toMatchObject({ type: 'BookingNotChangeable' });

    const cancelled = confirmed();
    cancelled.cancel(CancelledBy.HOST, moment);
    const refused = cancelled.changeDates(
      { stay: range('2030-06-11', '2030-06-14'), lines: newLines, nightlyPrices: [] },
      moment,
    );
    expect(refused.isFailure()).toBe(true);
    expect(cancelled.stay.from).toBe('2030-06-10');
    expect(cancelled.history.map(step => step.status)).toEqual([BookingStatus.CONFIRMED, BookingStatus.CANCELLED]);
  });

  it('shows the nights of the new stay, each at its own price, once the dates move', () => {
    const booking = confirmed({
      nightlyPrices: [
        { night: '2030-06-10', nightlyPrice: 10000 },
        { night: '2030-06-11', nightlyPrice: 10000 },
      ],
    });
    const moved = [
      { night: '2030-06-11', nightlyPrice: 10000 },
      { night: '2030-06-12', nightlyPrice: 10000 },
      { night: '2030-06-13', nightlyPrice: 15000 },
    ];

    booking.changeDates({ stay: range('2030-06-11', '2030-06-14'), lines: newLines, nightlyPrices: moved }, moment);

    expect(booking.toSnapshot().nightlyPrices).toEqual([
      { date: '2030-06-11', price: 10000 },
      { date: '2030-06-12', price: 10000 },
      { date: '2030-06-13', price: 15000 },
    ]);
  });
});
