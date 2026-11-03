import { Booking, BookingSnapshot } from '@Contexts/Booking/Domain/Booking/Booking';
import { Quote, QuoteSnapshot } from '@Contexts/Booking/Domain/Quote/Quote';

const TRAVELLER = 'tomas';
const HOST = 'ines';
const AT = '2026-12-05T10:00:00.000Z';
const HOUSE_RULES = { pets: true, smoking: false, events: false, checkInFrom: '16:00', checkOutBefore: '10:00' };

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
    lines: [{ label: 'Nights', for: 'host', amount: 24000 }],
    total: 24000,
    nightlyPrices: [],
    cancellationPolicy: 'strict',
    houseRules: HOUSE_RULES,
    status: 'confirmed',
    expiresAt: null,
    cancellation: null,
    refundOwed: false,
    paid: false,
    paymentDueBy: null,
    idempotencyKey: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    version: 2,
    ...overrides,
  });
}

/** A quote for another stay, as the handler gives it: the traveller's, at the listing's terms of today. */
function quoteFor(checkIn: string, checkOut: string, overrides: Partial<QuoteSnapshot> = {}): Quote {
  return Quote.fromSnapshot({
    id: 'q-2',
    travellerId: TRAVELLER,
    listingId: 'loft',
    checkIn,
    checkOut,
    guests: 2,
    nights: 3,
    lines: [
      { label: 'Nights', for: 'host', amount: 36000 },
      { label: 'Platform share', for: 'platform', amount: 0 },
    ],
    total: 36000,
    nightlyPrices: [],
    cancellationPolicy: 'flexible',
    houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
    createdAt: AT,
    validUntil: '2026-12-06T10:00:00.000Z',
    ...overrides,
  });
}

describe('Booking.changeDates', () => {
  it('shows the nights of the new stay, and no others (feature 44)', () => {
    const booking = confirmed();
    const nights = [
      { date: '2026-12-11', price: 12000 },
      { date: '2026-12-12', price: 9000 },
      { date: '2026-12-13', price: 12000 },
    ];
    const result = booking.changeDates({
      actorId: TRAVELLER,
      quote: quoteFor('2026-12-11', '2026-12-14', { nightlyPrices: nights }),
      at: AT,
    });

    expect(result.isSuccess()).toBe(true);
    expect(booking.nightlyPrices).toEqual(nights);
  });

  it('replaces the stay, its lines and its total, keeps its policy and house rules, and records BookingDatesChanged', () => {
    const booking = confirmed();
    const result = booking.changeDates({
      actorId: TRAVELLER,
      quote: quoteFor('2026-12-11', '2026-12-14'),
      at: AT,
    });

    expect(result.isSuccess()).toBe(true);
    expect(booking.checkIn).toBe('2026-12-11');
    expect(booking.checkOut).toBe('2026-12-14');
    expect(booking.nights).toBe(3);
    expect(booking.total).toBe(36000);
    expect(booking.lines).toEqual([
      { label: 'Nights', for: 'host', amount: 36000 },
      { label: 'Platform share', for: 'platform', amount: 0 },
    ]);
    expect(booking.cancellationPolicy).toBe('strict');
    expect(booking.houseRules).toEqual(HOUSE_RULES);
    expect(booking.status).toBe('confirmed');
    expect(booking.pullDomainEvents()).toEqual([
      expect.objectContaining({
        name: 'BookingDatesChangedEvent',
        payload: {
          bookingId: 'b-1',
          listingId: 'loft',
          travellerId: TRAVELLER,
          hostId: HOST,
          checkIn: '2026-12-11',
          checkOut: '2026-12-14',
          total: 36000,
        },
      }),
    ]);
  });

  it('keeps a changed step in its history, by the traveller, and nothing else', () => {
    const booking = confirmed();
    booking.changeDates({ actorId: TRAVELLER, quote: quoteFor('2026-12-11', '2026-12-14'), at: AT });

    expect(booking.pullStatusChanges()).toEqual([{ status: 'changed', by: TRAVELLER, at: AT }]);
  });

  it('refuses anyone but its traveller, host included, and changes nothing', () => {
    const booking = confirmed();
    const result = booking.changeDates({ actorId: HOST, quote: quoteFor('2026-12-11', '2026-12-14'), at: AT });

    expect(result.isFailure()).toBe(true);
    expect(booking.checkIn).toBe('2026-12-10');
    expect(booking.total).toBe(24000);
    expect(booking.pullDomainEvents()).toEqual([]);
  });

  it('refuses a booking that is not confirmed, and a cancelled one stays as it was', () => {
    const cancelled = confirmed({ status: 'cancelled', cancellation: { by: 'traveller', at: AT, refundable: 0 } });
    const result = cancelled.changeDates({ actorId: TRAVELLER, quote: quoteFor('2026-12-11', '2026-12-14'), at: AT });

    expect(result.isFailure()).toBe(true);
    expect(cancelled.checkIn).toBe('2026-12-10');
    expect(cancelled.pullDomainEvents()).toEqual([]);
  });

  it('is read back from its snapshot as the changed stay', () => {
    const booking = confirmed();
    booking.changeDates({ actorId: TRAVELLER, quote: quoteFor('2026-12-11', '2026-12-14'), at: AT });
    const snapshot = booking.toSnapshot();

    expect(Booking.fromSnapshot(snapshot).toSnapshot()).toEqual(snapshot);
    expect(snapshot).toMatchObject({ checkIn: '2026-12-11', checkOut: '2026-12-14', nights: 3, total: 36000 });
  });
});
