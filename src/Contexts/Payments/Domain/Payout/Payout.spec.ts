import { Payout } from './Payout';

const BOOKING = { bookingId: 'booking-1', amount: 9000 };

const NOW = new Date('2026-11-02T10:00:00Z');

const owed = (currency = 'EUR') => {
  const result = Payout.owe({
    hostId: 'host-1',
    providerAccountId: 'acct_1',
    owedOn: '2026-11-02',
    bookings: [BOOKING],
    attempt: 1,
    currency,
  });
  if (result.isFailure()) throw new Error('the payout should be owed');
  return result.data;
};

const weekly = (bookings = [BOOKING, { bookingId: 'booking-2', amount: 4000 }], attempt = 1) => {
  const result = Payout.owe({
    hostId: 'host-1',
    providerAccountId: 'acct_1',
    owedOn: '2026-11-02',
    bookings,
    attempt,
  });
  if (result.isFailure()) throw new Error('the payout should be owed');
  return result.data;
};

const answer = (overrides: Record<string, unknown> = {}) => ({
  id: 'po_1',
  account: 'acct_1',
  amount: 9000,
  currency: 'EUR',
  reference: 'booking-1',
  status: 'pending',
  ...overrides,
});

describe('Payout', () => {
  it('is owed for a whole amount above zero, and records nothing until the provider accepts it', () => {
    const payout = owed();

    expect(payout.status).toBe('owed');
    expect(payout.amount).toBe(9000);
    expect(payout.reference).toBe('booking-1');
    expect(payout.bookingIds).toEqual(['booking-1']);
    expect(payout.idempotencyKey).toBe('payout:booking-1:1');
    expect(payout.toSnapshot().requestedAt).toBeNull();
    expect(payout.pullDomainEvents()).toEqual([]);
  });

  it('is refused for an amount that is not a whole number of cents above zero', () => {
    for (const amount of [0, -5, 10.5, '9000', null]) {
      expect(
        Payout.owe({
          hostId: 'h',
          providerAccountId: 'a',
          owedOn: '2026-11-02',
          bookings: [{ bookingId: 'b', amount: amount as number }],
          attempt: 1,
        }).isFailure(),
      ).toBe(true);
    }
  });

  it('is refused for no booking, or a booking given twice (ADR 49)', () => {
    expect(
      Payout.owe({ hostId: 'h', providerAccountId: 'a', owedOn: '2026-11-02', bookings: [], attempt: 1 }).error?.type,
    ).toBe('InvalidPayoutBookings');
    expect(
      Payout.owe({
        hostId: 'h',
        providerAccountId: 'a',
        owedOn: '2026-11-02',
        bookings: [BOOKING, BOOKING],
        attempt: 1,
      }).error?.type,
    ).toBe('InvalidPayoutBookings');
  });

  it('pays a weekly list of bookings under an id of its own, the sum of their amounts, once for the host and day (ADR 49)', () => {
    const payout = weekly();

    expect(payout.bookingIds).toEqual(['booking-1', 'booking-2']);
    expect(payout.amount).toBe(13000);
    expect(payout.reference).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(payout.reference).not.toBe('booking-1');
    expect(payout.idempotencyKey).toBe(`payout:${payout.reference}:1`);
    expect(
      weekly([
        { bookingId: 'booking-9', amount: 1 },
        { bookingId: 'booking-8', amount: 2 },
      ]).reference,
    ).toBe(payout.reference);
    expect(Payout.referenceFor('host-1', '2026-11-09', ['booking-1', 'booking-2'])).not.toBe(payout.reference);
  });

  it('keeps the booking as the reference of a payout of one booking, weekly or not (request 33)', () => {
    expect(Payout.referenceFor('host-1', '2026-11-02', ['booking-1'])).toBe('booking-1');
  });

  it('is pending once the provider accepts the payout asked for, and records that it was requested', () => {
    const payout = owed();

    const result = payout.requestPayout(answer(), NOW);

    expect(result.isSuccess()).toBe(true);
    expect(payout.status).toBe('pending');
    expect(payout.providerPayoutId).toBe('po_1');
    expect(payout.toSnapshot().requestedAt).toBe('2026-11-02T10:00:00.000Z');
    const events = payout.pullDomainEvents();
    expect(events.map(event => event.name)).toEqual(['PayoutRequestedEvent']);
    expect(events[0]?.payload).toMatchObject({ reference: 'booking-1', bookingIds: ['booking-1'] });
  });

  it('is accepted for a weekly payout only under its own reference', () => {
    const payout = weekly();
    const reference = payout.reference;

    expect(payout.requestPayout({ ...answer({ amount: 13000, reference }) }, NOW).isSuccess()).toBe(true);
    expect(payout.status).toBe('pending');
  });

  it('refuses an answer about another account, amount, reference or status, and stays owed', () => {
    for (const wrong of [
      answer({ account: 'acct_2' }),
      answer({ amount: 8000 }),
      answer({ reference: 'booking-2' }),
      answer({ status: 'paid' }),
      answer({ id: '' }),
    ]) {
      const payout = owed();
      expect(payout.requestPayout(wrong, NOW).isFailure()).toBe(true);
      expect(payout.status).toBe('owed');
    }
  });

  it('is paid in the one currency it is owed in, and an answer in another currency is refused (ADR 88)', () => {
    const payout = owed('GBP');
    expect(payout.currency).toBe('GBP');

    expect(payout.requestPayout(answer({ currency: 'EUR' }), NOW).isFailure()).toBe(true);
    expect(payout.status).toBe('owed');

    expect(payout.requestPayout(answer({ currency: 'GBP' }), NOW).isSuccess()).toBe(true);
    expect(payout.receivePaid({ amount: 9000, currency: 'EUR' }, NOW).isFailure()).toBe(true);
    expect(payout.status).toBe('pending');
    expect(payout.receivePaid({ amount: 9000, currency: 'GBP' }, NOW).isSuccess()).toBe(true);
    expect(payout.status).toBe('paid');
  });

  it('is paid when the provider says so, once, and records it', () => {
    const payout = owed();
    payout.requestPayout(answer(), NOW);

    expect(payout.receivePaid({ amount: 9000 }, NOW).isSuccess()).toBe(true);
    expect(payout.status).toBe('paid');
    expect(payout.receivePaid({ amount: 9000 }, NOW).isSuccess()).toBe(true);

    const events = payout.pullDomainEvents();
    expect(events.map(event => event.name)).toEqual(['PayoutRequestedEvent', 'PayoutPaidEvent']);
  });

  it('reads failed when the provider says it failed, records it, and is never paid afterwards (ADR 38)', () => {
    const payout = owed();
    payout.requestPayout(answer(), NOW);

    payout.receiveFailed();
    payout.receiveFailed();
    expect(payout.receivePaid({ amount: 9000 }, NOW).isSuccess()).toBe(true);

    expect(payout.status).toBe('failed');
    expect(payout.providerPayoutId).toBe('po_1');
    expect(payout.pullDomainEvents().map(event => event.name)).toEqual(['PayoutRequestedEvent', 'PayoutFailedEvent']);
  });

  it('does not fail a payout the provider has not accepted', () => {
    const payout = owed();

    payout.receiveFailed();

    expect(payout.status).toBe('owed');
    expect(payout.pullDomainEvents()).toEqual([]);
  });

  it('numbers a new payout for a booking after its failed ones, under the next key (ADR 38)', () => {
    const second = Payout.owe({
      hostId: 'host-1',
      providerAccountId: 'acct_1',
      owedOn: '2026-11-02',
      bookings: [BOOKING],
      attempt: 2,
    });
    if (second.isFailure()) throw new Error('the payout should be owed');

    expect(second.data.idempotencyKey).toBe('payout:booking-1:2');
    expect(
      Payout.owe({
        hostId: 'host-1',
        providerAccountId: 'acct_1',
        owedOn: '2026-11-02',
        bookings: [BOOKING],
        attempt: 0,
      }).isFailure(),
    ).toBe(true);
  });

  it('is rebuilt from storage without recording anything', () => {
    const payout = weekly();
    payout.requestPayout(answer({ amount: 13000, reference: payout.reference }), NOW);
    payout.receivePaid({ amount: 13000 }, NOW);

    const restored = Payout.fromSnapshot({ ...payout.toSnapshot(), version: 2 });

    expect(restored.status).toBe('paid');
    expect(restored.bookingIds).toEqual(['booking-1', 'booking-2']);
    expect(restored.toSnapshot().paidAt).not.toBeNull();
    expect(restored.pullDomainEvents()).toEqual([]);
  });

  describe('what the host owed (ADR 161)', () => {
    it('is deducted as the payout is opened: the provider is asked for the rest, and the bookings keep what each earned', () => {
      const payout = weekly();

      expect(payout.deductDebt(3000, NOW).isSuccess()).toBe(true);

      expect(payout.grossAmount).toBe(13000);
      expect(payout.deducted).toBe(3000);
      expect(payout.amount).toBe(10000);
      expect(payout.status).toBe('owed');
      expect(payout.bookings).toEqual([BOOKING, { bookingId: 'booking-2', amount: 4000 }]);
      expect(payout.toSnapshot()).toMatchObject({ amount: 10000, deducted: 3000 });
      expect(payout.pullDomainEvents()).toEqual([]);

      // The provider's answer is checked against what is asked, the rest.
      expect(payout.requestPayout(answer({ amount: 13000, reference: payout.reference }), NOW).isFailure()).toBe(true);
      expect(payout.requestPayout(answer({ amount: 10000, reference: payout.reference }), NOW).isSuccess()).toBe(true);
      expect(payout.status).toBe('pending');
    });

    it('moves no money when the debt takes it whole: it reads paid at once, and is never asked of the provider', () => {
      const payout = owed();

      expect(payout.deductDebt(9000, NOW).isSuccess()).toBe(true);

      expect(payout.amount).toBe(0);
      expect(payout.status).toBe('paid');
      expect(payout.providerPayoutId).toBeNull();
      expect(payout.toSnapshot()).toMatchObject({ requestedAt: NOW.toISOString(), paidAt: NOW.toISOString() });
      const [event] = payout.pullDomainEvents();
      expect(event?.name).toBe('PayoutPaidEvent');
      expect(event?.payload).toMatchObject({ amount: 0, bookingIds: ['booking-1'] });
    });

    it('takes a deduction once, from 0 to what the bookings earned, while the payout is owed', () => {
      for (const amount of [-1, 9001, 10.5, '100', null]) {
        expect(owed().deductDebt(amount, NOW).isFailure()).toBe(true);
      }

      const payout = owed();
      payout.deductDebt(0, NOW);
      expect(payout.amount).toBe(9000);
      payout.deductDebt(1000, NOW);
      payout.deductDebt(2000, NOW);
      expect(payout.deducted).toBe(1000);

      const pending = owed();
      pending.requestPayout(answer(), NOW);
      pending.deductDebt(1000, NOW);
      expect(pending.deducted).toBe(0);
    });

    it('is kept when the payout is rebuilt from storage', () => {
      const payout = owed();
      payout.deductDebt(2500, NOW);

      const restored = Payout.fromSnapshot({ ...payout.toSnapshot(), version: 1 });

      expect(restored.deducted).toBe(2500);
      expect(restored.amount).toBe(6500);
    });
  });
});
