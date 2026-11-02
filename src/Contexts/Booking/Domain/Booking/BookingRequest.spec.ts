import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { Booking, BookingRequest } from '@Contexts/Booking/Domain/Booking/Booking';
import { BookingStatus } from '@Contexts/Booking/Domain/Booking/BookingStatus';

const stay = (): NightRange => {
  const range = NightRange.from({ from: '2030-06-01', to: '2030-06-03' });
  if (range.isFailure()) throw range.error;
  return range.data;
};

const lines = [{ label: 'Nights', for: 'host', amount: 20000 }];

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

/** A request made at 10:00 that its host has until 11:00 to decide. */
const requested = (): Booking => {
  const made = Booking.request({ ...requestOf(), ttlSeconds: 3600 });
  if (made.isFailure()) throw made.error;
  return made.data;
};

const at = (time: string) => new Date(`2030-05-01T${time}Z`);

describe('Booking requests', () => {
  it('asks for a booking that waits for its host, until its time runs out, and records the request', () => {
    const booking = requested();

    expect(booking.toSnapshot()).toMatchObject({
      status: BookingStatus.REQUESTED,
      expiresAt: '2030-05-01T11:00:00.000Z',
      total: 20000,
    });
    const events = booking.pullDomainEvents();
    expect(events.map(event => event.payload)).toEqual([
      expect.objectContaining({ bookingId: booking.id.value, expiresAt: '2030-05-01T11:00:00.000Z' }),
    ]);
  });

  it('is accepted by its host while it waits: confirmed, with its own fact recorded, and nothing else', () => {
    const booking = requested();
    booking.pullDomainEvents();

    expect(booking.accept(at('10:30:00')).isSuccess()).toBe(true);

    expect(booking.toSnapshot().status).toBe(BookingStatus.CONFIRMED);
    expect(booking.pullDomainEvents().map(event => event.payload)).toEqual([
      expect.objectContaining({ bookingId: booking.id.value, hostId: 'host-1' }),
    ]);
  });

  it('is declined by its host while it waits: declined, and its decline recorded', () => {
    const booking = requested();
    booking.pullDomainEvents();

    expect(booking.decline(at('10:30:00')).isSuccess()).toBe(true);

    expect(booking.toSnapshot().status).toBe(BookingStatus.DECLINED);
    expect(booking.pullDomainEvents()).toHaveLength(1);
  });

  it('is refused a decision once decided: a second accept, or a decline after an accept, is not waiting', () => {
    const booking = requested();
    booking.accept(at('10:10:00'));

    const again = booking.accept(at('10:20:00'));
    const declined = booking.decline(at('10:20:00'));

    expect(again.isFailure() && again.error.type).toBe('RequestNotWaiting');
    expect(declined.isFailure() && declined.error.type).toBe('RequestNotWaiting');
  });

  it('reads as expired the moment its time has passed, and refuses both decisions then, without anyone expiring it', () => {
    const booking = requested();

    expect(booking.statusAt(at('10:59:59'))).toBe(BookingStatus.REQUESTED);
    expect(booking.statusAt(at('11:00:00'))).toBe(BookingStatus.EXPIRED);

    const accepted = booking.accept(at('11:00:00'));
    const declined = booking.decline(at('11:30:00'));
    expect(accepted.isFailure() && accepted.error.type).toBe('RequestExpired');
    expect(declined.isFailure() && declined.error.type).toBe('RequestExpired');
    expect(booking.toSnapshot().status).toBe(BookingStatus.REQUESTED);
  });

  it('is expired by the sweep only once its time has passed, recording the expiry once', () => {
    const booking = requested();

    const early = booking.expire(at('10:59:00'));
    expect(early.isFailure() && early.error.type).toBe('RequestNotExpired');

    expect(booking.expire(at('11:00:00')).isSuccess()).toBe(true);
    expect(booking.toSnapshot().status).toBe(BookingStatus.EXPIRED);
    expect(booking.pullDomainEvents().map(event => event.payload)).toEqual([
      expect.objectContaining({ bookingId: booking.id.value }),
      expect.objectContaining({ bookingId: booking.id.value }),
    ]);

    const twice = booking.expire(at('12:00:00'));
    expect(twice.isFailure() && twice.error.type).toBe('RequestNotWaiting');
  });

  it('confirms at once in instant mode, and that booking is not waiting for anyone', () => {
    const booked = Booking.confirm(requestOf());
    if (booked.isFailure()) throw booked.error;

    expect(booked.data.toSnapshot().status).toBe(BookingStatus.CONFIRMED);
    expect(booked.data.toSnapshot().expiresAt).toBeUndefined();
    const accepted = booked.data.accept(at('10:05:00'));
    expect(accepted.isFailure() && accepted.error.type).toBe('RequestNotWaiting');
  });

  it('is rebuilt from its snapshot with its status, its expiry and its version, recording nothing', () => {
    const snapshot = { ...requested().toSnapshot(), version: 3 };

    const rebuilt = Booking.fromSnapshot(snapshot);

    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });
});
