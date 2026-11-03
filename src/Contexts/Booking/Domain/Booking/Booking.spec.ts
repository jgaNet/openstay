import { Booking, BookingSnapshot, contactShared } from '@Contexts/Booking/Domain/Booking/Booking';
import { Quote, QuoteSnapshot, quoteValidAt } from '@Contexts/Booking/Domain/Quote/Quote';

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
    nightlyPrices: [],
    cancellationPolicy: 'moderate',
    houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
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
    waiting.accept({ actorId: HOST, paymentTtlSeconds: 3600, at: AT_5_DAYS });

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

function quoteFor(overrides: Partial<QuoteSnapshot> = {}): Quote {
  return Quote.fromSnapshot({
    id: 'q-2',
    travellerId: TRAVELLER,
    listingId: 'loft',
    checkIn: '2026-12-20',
    checkOut: '2026-12-23',
    guests: 2,
    nights: 3,
    lines: [
      { label: 'Nights', for: 'host', amount: 36000 },
      { label: 'Cleaning fee', for: 'host', amount: 3000 },
      { label: 'Tourist tax', for: 'external', amount: 1500 },
      { label: 'Platform share', for: 'platform', amount: 0 },
    ],
    total: 40500,
    nightlyPrices: [],
    cancellationPolicy: 'strict',
    houseRules: { pets: true, smoking: false, events: false, checkInFrom: '16:00', checkOutBefore: '10:00' },
    createdAt: AT_5_DAYS,
    validUntil: '2026-12-06T10:00:00.000Z',
    ...overrides,
  });
}

describe('Booking conditions: every version the booking was under, and who brought it (ADR 29)', () => {
  it('keeps the first version when the booking is made: its traveller brought it, at the time it was made', () => {
    const made = Booking.book({
      request: {
        travellerId: TRAVELLER,
        quote: quoteFor({ validUntil: '2026-12-06T10:00:00.000Z' }),
        listing: { hostId: HOST, published: true, requiresDecision: false },
        idempotencyKey: null,
      },
      requestTtlSeconds: 3600,
      paymentTtlSeconds: 3600,
      at: AT_5_DAYS,
    });

    const versions = made.data?.pullConditionsVersions();
    expect(versions).toEqual([
      {
        since: AT_5_DAYS,
        by: TRAVELLER,
        checkIn: '2026-12-20',
        checkOut: '2026-12-23',
        guests: 2,
        lines: expect.any(Array),
        total: 40500,
        cancellationPolicy: 'strict',
        houseRules: { pets: true, smoking: false, events: false, checkInFrom: '16:00', checkOutBefore: '10:00' },
      },
    ]);
  });

  it('keeps a version for a request too, when it is made and waiting for its host', () => {
    const made = Booking.book({
      request: {
        travellerId: TRAVELLER,
        quote: quoteFor({ validUntil: '2026-12-06T10:00:00.000Z' }),
        listing: { hostId: HOST, published: true, requiresDecision: true },
        idempotencyKey: null,
      },
      requestTtlSeconds: 3600,
      paymentTtlSeconds: 3600,
      at: AT_5_DAYS,
    });

    expect(made.data?.pullConditionsVersions()).toEqual([expect.objectContaining({ since: AT_5_DAYS, by: TRAVELLER })]);
  });

  it('adds a version when the traveller changes the dates, brought by the traveller, and keeps the first unchanged', () => {
    const booking = confirmed();
    booking.pullConditionsVersions();
    const moved = quoteFor({ checkIn: '2026-12-15', checkOut: '2026-12-16', nights: 1, total: 15000 });

    expect(booking.changeDates({ actorId: TRAVELLER, quote: moved, at: AT_5_DAYS }).isSuccess()).toBe(true);

    expect(booking.pullConditionsVersions()).toEqual([
      expect.objectContaining({
        since: AT_5_DAYS,
        by: TRAVELLER,
        checkIn: '2026-12-15',
        checkOut: '2026-12-16',
        total: 15000,
        cancellationPolicy: 'moderate',
      }),
    ]);
  });

  it('keeps no version for a change refused, and hands versions over once', () => {
    const booking = confirmed();
    expect(booking.changeDates({ actorId: HOST, quote: quoteFor(), at: AT_5_DAYS }).isFailure()).toBe(true);
    expect(booking.pullConditionsVersions()).toEqual([]);

    booking.changeDates({ actorId: TRAVELLER, quote: quoteFor(), at: AT_5_DAYS });
    expect(booking.pullConditionsVersions()).toHaveLength(1);
    expect(booking.pullConditionsVersions()).toEqual([]);
    expect(Booking.fromSnapshot(booking.toSnapshot()).pullConditionsVersions()).toEqual([]);
  });
});

describe('quoteValidAt: a quote is valid until its validUntil, booked or not (ADR 29)', () => {
  it('is valid before its validUntil and not at or after it', () => {
    const quote = quoteFor({ validUntil: '2026-12-06T10:00:00.000Z' });

    expect(quoteValidAt(quote, '2026-12-06T09:59:59.999Z')).toBe(true);
    expect(quoteValidAt(quote, '2026-12-06T10:00:00.000Z')).toBe(false);
    expect(quoteValidAt(quote, '2026-12-07T00:00:00.000Z')).toBe(false);
  });
});

describe('Booking lapse: a confirmed booking nobody pays by its deadline lapses (ADR 34)', () => {
  const DUE = '2026-12-05T11:00:00.000Z';
  const BEFORE_DUE = '2026-12-05T10:59:59.000Z';
  const AFTER_LAPSE = '2026-12-05T12:00:00.000Z';

  it('is due to be paid a payment TTL after it is confirmed at once', () => {
    const made = Booking.book({
      request: {
        travellerId: TRAVELLER,
        quote: quoteFor({ validUntil: '2026-12-06T10:00:00.000Z' }),
        listing: { hostId: HOST, published: true, requiresDecision: false },
        idempotencyKey: null,
      },
      requestTtlSeconds: 3600,
      paymentTtlSeconds: 3600,
      at: AT_5_DAYS,
    });

    expect(made.data?.paymentDueBy).toBe(DUE);
  });

  it('lapses at its deadline, with nobody acting: its nights are its history says so by nobody, and BookingLapsed is recorded', () => {
    const booking = confirmed({ paymentDueBy: DUE });

    expect(booking.isLapseDue(BEFORE_DUE)).toBe(false);
    expect(booking.lapse({ at: BEFORE_DUE }).isSuccess()).toBe(true);
    expect(booking.status).toBe('confirmed');

    expect(booking.isLapseDue(DUE)).toBe(true);
    expect(booking.lapse({ at: DUE }).isSuccess()).toBe(true);
    expect(booking.status).toBe('lapsed');
    expect(booking.pullStatusChanges()).toEqual([{ status: 'lapsed', by: null, at: DUE }]);
    expect(booking.pullDomainEvents()).toEqual([
      expect.objectContaining({
        name: 'BookingLapsedEvent',
        payload: { bookingId: 'b-1', listingId: 'loft', travellerId: TRAVELLER, hostId: HOST },
      }),
    ]);
  });

  it('does not lapse a booking that is paid, nor one with no deadline', () => {
    expect(confirmed({ paymentDueBy: DUE, paid: true }).isLapseDue(DUE)).toBe(false);
    expect(confirmed({ paymentDueBy: null }).isLapseDue(DUE)).toBe(false);

    const paid = confirmed({ paymentDueBy: DUE, paid: true });
    paid.lapse({ at: DUE });
    expect(paid.status).toBe('confirmed');
    expect(paid.pullDomainEvents()).toEqual([]);
  });

  it('is no longer cancelled, and its status stays lapsed when it is paid late', () => {
    const booking = confirmed({ paymentDueBy: DUE });
    booking.lapse({ at: DUE });

    expect(booking.cancel({ actorId: TRAVELLER, at: AFTER_LAPSE }).isFailure()).toBe(true);
    expect(booking.markPaid().isSuccess()).toBe(true);
    expect(booking.status).toBe('lapsed');
    expect(booking.paid).toBe(true);
  });

  it('is a lapse of a confirmed booking only, and a lapsed one still shows its parties to each other (ADR 10)', () => {
    expect(contactShared('lapsed')).toBe(true);
    expect(confirmed({ status: 'requested', paymentDueBy: null }).isLapseDue(DUE)).toBe(false);
  });
});
