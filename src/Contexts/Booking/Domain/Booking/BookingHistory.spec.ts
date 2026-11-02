import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { Booking, BookingRequest } from '@Contexts/Booking/Domain/Booking/Booking';
import { BookingStatus } from '@Contexts/Booking/Domain/Booking/BookingStatus';
import { CancelledBy } from '@Contexts/Booking/Domain/Booking/Refund';
import { historyAt, storedStateHistory } from '@Contexts/Booking/Domain/Booking/BookingHistory';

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

const made = (result: { isFailure(): boolean; data?: Booking; error?: unknown }): Booking => {
  if (result.isFailure() || !result.data) throw result.error;
  return result.data;
};

const confirmedAtOnce = (): Booking => made(Booking.confirm(requestOf()));
const requested = (): Booking => made(Booking.request({ ...requestOf(), ttlSeconds: 3600 }));

const requestedAt = new Date('2030-05-01T10:00:00Z');
const expiresAt = new Date('2030-05-01T11:00:00Z');
const early = new Date('2030-06-01T09:00:00Z');
/** A moment while the request still waits for its host, before it expires. */
const waiting = new Date('2030-05-01T10:30:00Z');

describe('Booking history', () => {
  it('starts a booking confirmed at once with one step, made by nobody', () => {
    expect(confirmedAtOnce().history).toEqual([
      { status: BookingStatus.CONFIRMED, by: null, at: new Date('2030-05-01T10:00:00Z') },
    ]);
  });

  it('starts a request with its traveller as the one who made it', () => {
    expect(requested().history).toEqual([{ status: BookingStatus.REQUESTED, by: 'traveller-1', at: requestedAt }]);
  });

  it('records the host as the one who accepts or declines a request, and when', () => {
    const accepted = requested();
    expect(accepted.accept(waiting).isSuccess()).toBe(true);
    expect(accepted.history.slice(1)).toEqual([{ status: BookingStatus.CONFIRMED, by: 'host-1', at: waiting }]);

    const declined = requested();
    expect(declined.decline(waiting).isSuccess()).toBe(true);
    expect(declined.history.slice(1)).toEqual([{ status: BookingStatus.DECLINED, by: 'host-1', at: waiting }]);
  });

  it('records a request that expired with nobody acting, at the moment it expired', () => {
    const expired = requested();
    expect(expired.expire(new Date('2030-05-01T12:00:00Z')).isSuccess()).toBe(true);
    expect(expired.history.slice(1)).toEqual([{ status: BookingStatus.EXPIRED, by: null, at: expiresAt }]);
  });

  it('records a cancellation by the traveller, or by the host of the listing, as the party that cancelled', () => {
    const byTraveller = confirmedAtOnce();
    expect(byTraveller.cancel(CancelledBy.TRAVELLER, early).isSuccess()).toBe(true);
    expect(byTraveller.history.slice(1)).toEqual([{ status: BookingStatus.CANCELLED, by: 'traveller-1', at: early }]);

    const byHost = confirmedAtOnce();
    expect(byHost.cancel(CancelledBy.HOST, early).isSuccess()).toBe(true);
    expect(byHost.history.slice(1)).toEqual([{ status: BookingStatus.CANCELLED, by: 'host-1', at: early }]);
  });

  it('keeps a refused change out of the history', () => {
    const booking = confirmedAtOnce();
    expect(booking.decline(early).isFailure()).toBe(true);
    expect(booking.accept(early).isFailure()).toBe(true);
    expect(booking.history).toHaveLength(1);
  });

  it('is kept through a snapshot, oldest first', () => {
    const booking = requested();
    booking.accept(waiting);
    const rebuilt = Booking.fromSnapshot(booking.toSnapshot());

    expect(rebuilt.history).toEqual(booking.history);
    expect(rebuilt.toSnapshot().history).toEqual([
      { status: 'requested', by: 'traveller-1', at: requestedAt.toISOString() },
      { status: 'confirmed', by: 'host-1', at: waiting.toISOString() },
    ]);
  });
});

describe('the history of a booking made before it was kept', () => {
  const stored = {
    status: BookingStatus.REQUESTED,
    createdAt: requestedAt,
    expiresAt,
    travellerId: 'traveller-1',
    hostId: 'host-1',
  };

  it('reads as the one state its row records, with who and when it says', () => {
    expect(storedStateHistory(stored)).toEqual([
      { status: BookingStatus.REQUESTED, by: 'traveller-1', at: requestedAt },
    ]);
    expect(storedStateHistory({ ...stored, status: BookingStatus.CONFIRMED })).toEqual([
      { status: BookingStatus.CONFIRMED, by: 'host-1', at: requestedAt },
    ]);
    expect(
      storedStateHistory({
        ...stored,
        status: BookingStatus.CONFIRMED,
        expiresAt: undefined,
      }),
    ).toEqual([{ status: BookingStatus.CONFIRMED, by: null, at: requestedAt }]);
    expect(storedStateHistory({ ...stored, status: BookingStatus.EXPIRED })).toEqual([
      { status: BookingStatus.EXPIRED, by: null, at: expiresAt },
    ]);
    expect(
      storedStateHistory({
        ...stored,
        status: BookingStatus.CANCELLED,
        expiresAt: undefined,
        cancelledBy: CancelledBy.HOST,
        cancelledAt: early,
      }),
    ).toEqual([{ status: BookingStatus.CANCELLED, by: 'host-1', at: early }]);
  });

  it('shows the expiry of a request whose time has passed, before the sweep records it', () => {
    const recorded = [{ status: BookingStatus.REQUESTED, by: 'traveller-1', at: requestedAt }];

    expect(historyAt(recorded, expiresAt, new Date('2030-05-01T10:59:00Z'))).toEqual(recorded);
    expect(historyAt(recorded, expiresAt, new Date('2030-05-01T11:00:00Z'))).toEqual([
      ...recorded,
      { status: BookingStatus.EXPIRED, by: null, at: expiresAt },
    ]);
  });
});
