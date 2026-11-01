import { Booking, BookingSnapshot } from '@Contexts/Booking/Domain/Booking/Booking';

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
