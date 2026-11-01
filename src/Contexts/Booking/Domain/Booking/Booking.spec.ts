import { Booking, BookingSnapshot, contactShared } from '@Contexts/Booking/Domain/Booking/Booking';

const TRAVELLER = 'tomas';
const HOST = 'ines';
const AT_5_DAYS = '2026-12-05T10:00:00.000Z';

function confirmed(overrides: Partial<BookingSnapshot> = {}): Booking {
  return Booking.fromSnapshot({
    id: 'b-1',
    quoteId: 'q-1',
    listingId: 'loft',
    travellerId: TRAVELLER,
    hostId: HOST,
    checkIn: '2026-12-10',
    checkOut: '2026-12-12',
    guests: 2,
    nights: 2,
    lines: [
      { label: 'Nights', for: 'host', amount: 24000 },
      { label: 'Cleaning fee', for: 'host', amount: 3000 },
      { label: 'Tourist tax', for: 'external', amount: 1000 },
      { label: 'Platform share', for: 'platform', amount: 0 },
    ],
    total: 28000,
    cancellationPolicy: 'moderate',
    houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
    status: 'confirmed',
    expiresAt: null,
    cancellation: null,
    refundOwed: false,
    idempotencyKey: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    version: 2,
    ...overrides,
  });
}

describe('Booking.cancel', () => {
  it('lets the traveller cancel, records what is refundable and that it is owed, and records BookingCancelled', () => {
    const booking = confirmed();
    const result = booking.cancel({ actorId: TRAVELLER, at: AT_5_DAYS });

    expect(result.isSuccess()).toBe(true);
    expect(booking.status).toBe('cancelled');
    expect(booking.cancellation).toEqual({ by: 'traveller', at: AT_5_DAYS, refundable: 1000 + 27000 });
    expect(booking.refund).toEqual({ amount: 28000, status: 'owed' });
    expect(booking.pullDomainEvents()).toEqual([
      expect.objectContaining({
        name: 'BookingCancelledEvent',
        payload: {
          bookingId: 'b-1',
          listingId: 'loft',
          travellerId: TRAVELLER,
          hostId: HOST,
          by: 'traveller',
          at: AT_5_DAYS,
          refundable: 28000,
        },
      }),
    ]);
  });

  it('lets the host cancel, and refunds everything', () => {
    const booking = confirmed();
    expect(booking.cancel({ actorId: HOST, at: AT_5_DAYS }).isSuccess()).toBe(true);
    expect(booking.cancellation?.by).toBe('host');
    expect(booking.refund?.amount).toBe(28000);
  });

  it('refuses anyone who is neither the traveller nor the host, and changes nothing', () => {
    const booking = confirmed();
    const result = booking.cancel({ actorId: 'rita', at: AT_5_DAYS });

    expect(result.isFailure()).toBe(true);
    expect(booking.status).toBe('confirmed');
    expect(booking.refund).toBeNull();
    expect(booking.pullDomainEvents()).toEqual([]);
  });

  it('cancels only once: a cancelled booking refuses a second cancellation and keeps its first', () => {
    const booking = confirmed();
    booking.cancel({ actorId: TRAVELLER, at: AT_5_DAYS });
    const second = booking.cancel({ actorId: HOST, at: AT_5_DAYS });

    expect(second.isFailure()).toBe(true);
    expect(booking.cancellation?.by).toBe('traveller');
  });

  it('cancels only a confirmed booking: a request waiting for its host is refused', () => {
    const waiting = confirmed({ status: 'requested', expiresAt: '2026-12-08T10:00:00.000Z' });
    expect(waiting.cancel({ actorId: TRAVELLER, at: AT_5_DAYS }).isFailure()).toBe(true);
    expect(waiting.status).toBe('requested');
  });

  it('keeps the refund owed, never refunded, and reads it back from the snapshot', () => {
    const booking = confirmed();
    booking.cancel({ actorId: TRAVELLER, at: AT_5_DAYS });
    const restored = Booking.fromSnapshot(booking.toSnapshot());

    expect(restored.refund).toEqual({ amount: 28000, status: 'owed' });
    expect(restored.cancellation).toEqual(booking.cancellation);
    expect(restored.toSnapshot().refundOwed).toBe(true);
  });

  it('gives no cancellation or refund to a booking that was not cancelled', () => {
    const booking = confirmed();
    expect(booking.cancellation).toBeNull();
    expect(booking.refund).toBeNull();
  });
});

const EXPIRES = '2026-12-08T10:00:00.000Z';
const AFTER_EXPIRY = '2026-12-09T10:00:00.000Z';

describe('Booking history: the changes of its state, as they happened (ADR 10)', () => {
  it('records a cancellation by the account that made it, at the time it was made', () => {
    const booking = confirmed();
    booking.cancel({ actorId: TRAVELLER, at: AT_5_DAYS });

    expect(booking.pullStatusChanges()).toEqual([{ status: 'cancelled', by: TRAVELLER, at: AT_5_DAYS }]);
  });

  it('records an accepted request as confirmed by its host', () => {
    const waiting = confirmed({ status: 'requested', expiresAt: EXPIRES });
    waiting.accept({ actorId: HOST, at: AT_5_DAYS });

    expect(waiting.pullStatusChanges()).toEqual([{ status: 'confirmed', by: HOST, at: AT_5_DAYS }]);
  });

  it('records a declined request as declined by its host', () => {
    const waiting = confirmed({ status: 'requested', expiresAt: EXPIRES });
    waiting.decline({ actorId: HOST, at: AT_5_DAYS });

    expect(waiting.pullStatusChanges()).toEqual([{ status: 'declined', by: HOST, at: AT_5_DAYS }]);
  });

  it('records an expired request by nobody, at the moment its time ran out, not when the sweep got to it', () => {
    const waiting = confirmed({ status: 'requested', expiresAt: EXPIRES });
    waiting.expire({ at: AFTER_EXPIRY });

    expect(waiting.pullStatusChanges()).toEqual([{ status: 'expired', by: null, at: EXPIRES }]);
  });

  it('records nothing for a refused decision or a sweep that finds nothing to do', () => {
    const booking = confirmed();
    expect(booking.cancel({ actorId: 'rita', at: AT_5_DAYS }).isFailure()).toBe(true);
    expect(booking.expire({ at: AFTER_EXPIRY }).isSuccess()).toBe(true);

    expect(booking.pullStatusChanges()).toEqual([]);
  });

  it('hands its changes over once, and keeps none of them in its snapshot', () => {
    const booking = confirmed();
    booking.cancel({ actorId: TRAVELLER, at: AT_5_DAYS });

    expect(booking.pullStatusChanges()).toHaveLength(1);
    expect(booking.pullStatusChanges()).toEqual([]);
    expect(Booking.fromSnapshot(booking.toSnapshot()).pullStatusChanges()).toEqual([]);
  });
});

describe('contactShared: when the two parties of a booking may see each other (ADR 10)', () => {
  it('shares it once a booking was confirmed, and still after its cancellation', () => {
    expect(contactShared('confirmed')).toBe(true);
    expect(contactShared('cancelled')).toBe(true);
  });

  it('never shares it while a request waits, or once it was declined or expired', () => {
    expect(contactShared('requested')).toBe(false);
    expect(contactShared('declined')).toBe(false);
    expect(contactShared('expired')).toBe(false);
  });
});
