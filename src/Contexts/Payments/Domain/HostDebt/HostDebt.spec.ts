import { HostDebt } from './HostDebt';
import { HostDebtDeductedEvent, HostDebtIncurredEvent, HostDebtRestoredEvent } from './HostDebtEvents';

const NOW = new Date('2026-12-16T10:00:00Z');

const refund = (overrides: Partial<Parameters<HostDebt['incur']>[0]> = {}) => ({
  refundId: 'refund-1',
  bookingId: 'booking-1',
  payoutId: 'payout-1',
  refunded: 3000,
  paidOut: 9000,
  ...overrides,
});

const owing = (amount = 3000) => {
  const debt = HostDebt.open({ hostId: 'host-1', currency: 'EUR' });
  const incurred = debt.incur(refund({ refunded: amount }), NOW);
  if (incurred.isFailure()) throw new Error('the debt should be incurred');
  debt.pullDomainEvents();
  return debt;
};

describe('HostDebt (ADR 161)', () => {
  it('owes nothing when it is opened, and records nothing', () => {
    const debt = HostDebt.open({ hostId: 'host-1', currency: 'EUR' });

    expect(debt.owed).toBe(0);
    expect(debt.movements).toEqual([]);
    expect(debt.pullDomainEvents()).toEqual([]);
  });

  it('makes the host owe a refund made after the payout, and records it', () => {
    const debt = HostDebt.open({ hostId: 'host-1', currency: 'EUR' });

    const incurred = debt.incur(refund(), NOW);

    expect(incurred.isSuccess() && incurred.data).toBe(3000);
    expect(debt.owed).toBe(3000);
    const [event] = debt.pullDomainEvents();
    expect(event).toBeInstanceOf(HostDebtIncurredEvent);
    expect(event?.payload).toMatchObject({
      hostId: 'host-1',
      currency: 'EUR',
      bookingId: 'booking-1',
      refundId: 'refund-1',
      payoutId: 'payout-1',
      amount: 3000,
      owed: 3000,
      at: NOW.toISOString(),
    });
  });

  it('owes at most what the payout paid for the booking, refunds after it counted together', () => {
    const debt = HostDebt.open({ hostId: 'host-1', currency: 'EUR' });

    debt.incur(refund({ refundId: 'refund-1', refunded: 6000 }), NOW);
    const second = debt.incur(refund({ refundId: 'refund-2', refunded: 6000 }), NOW);
    const third = debt.incur(refund({ refundId: 'refund-3', refunded: 100 }), NOW);

    expect(second.isSuccess() && second.data).toBe(3000);
    expect(third.isSuccess() && third.data).toBe(0);
    expect(debt.owed).toBe(9000);
  });

  it('counts a refund once, however often it is heard', () => {
    const debt = owing();

    const again = debt.incur(refund(), NOW);

    expect(again.isSuccess() && again.data).toBe(0);
    expect(debt.owed).toBe(3000);
    expect(debt.pullDomainEvents()).toEqual([]);
  });

  it('refuses an amount that is not a whole number of cents', () => {
    const debt = HostDebt.open({ hostId: 'host-1', currency: 'EUR' });

    for (const refunded of [0, -1, 10.5, '3000', null]) {
      const incurred = debt.incur(refund({ refunded }), NOW);
      expect(incurred.isFailure() && incurred.error.type).toBe('InvalidHostDebtAmount');
    }
    expect(debt.deduct('payout-2', -1, NOW).isFailure()).toBe(true);
    expect(debt.owed).toBe(0);
  });

  it('is deducted from the next payout, never below zero, and the rest is carried over', () => {
    const debt = owing(3000);

    const first = debt.deduct('payout-2', 1000, NOW);
    expect(first.isSuccess() && first.data).toBe(1000);
    expect(debt.owed).toBe(2000);
    const [event] = debt.pullDomainEvents();
    expect(event).toBeInstanceOf(HostDebtDeductedEvent);
    expect(event?.payload).toMatchObject({ payoutId: 'payout-2', amount: 1000, owed: 2000 });

    const second = debt.deduct('payout-3', 5000, NOW);
    expect(second.isSuccess() && second.data).toBe(2000);
    expect(debt.owed).toBe(0);

    const third = debt.deduct('payout-4', 5000, NOW);
    expect(third.isSuccess() && third.data).toBe(0);
    debt.pullDomainEvents();
    expect(debt.pullDomainEvents()).toEqual([]);
  });

  it('keeps what was owed and what was deducted apart, as movements', () => {
    const debt = owing(3000);
    debt.deduct('payout-2', 1000, NOW);

    expect(debt.movements.map(({ kind, amount, payoutId }) => ({ kind, amount, payoutId }))).toEqual([
      { kind: 'incurred', amount: 3000, payoutId: 'payout-1' },
      { kind: 'deducted', amount: 1000, payoutId: 'payout-2' },
    ]);
  });

  it('deducts once per payout: asked again, it answers what it deducted', () => {
    const debt = owing(3000);
    debt.deduct('payout-2', 1000, NOW);

    const again = debt.deduct('payout-2', 1000, NOW);

    expect(again.isSuccess() && again.data).toBe(1000);
    expect(debt.owed).toBe(2000);
  });

  it('owes again what a failed payout deducted, once', () => {
    const debt = owing(3000);
    debt.deduct('payout-2', 5000, NOW);
    debt.pullDomainEvents();

    debt.payoutFailed('payout-2', NOW);
    debt.payoutFailed('payout-2', NOW);

    expect(debt.owed).toBe(3000);
    const events = debt.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(HostDebtRestoredEvent);
    expect(events[0]?.payload).toMatchObject({ payoutId: 'payout-2', restored: 3000, cancelled: 0, owed: 3000 });
  });

  it('no longer owes a refund made after a payout that failed: the payout that gives way to it pays the booking less the refund', () => {
    const debt = owing(3000);

    debt.payoutFailed('payout-1', NOW);

    expect(debt.owed).toBe(0);
    expect(debt.pullDomainEvents()[0]?.payload).toMatchObject({ restored: 0, cancelled: 3000, owed: 0 });
  });

  it('changes nothing when a payout it knows nothing of failed', () => {
    const debt = owing(3000);

    debt.payoutFailed('payout-9', NOW);

    expect(debt.owed).toBe(3000);
    expect(debt.pullDomainEvents()).toEqual([]);
  });

  it('is rebuilt from storage as it was saved, recording nothing, and throws on a corrupted movement', () => {
    const debt = owing(3000);
    debt.deduct('payout-2', 1000, NOW);

    const rebuilt = HostDebt.fromSnapshot({ ...debt.toSnapshot(), version: 2 });

    expect(rebuilt.owed).toBe(2000);
    expect(rebuilt.version).toBe(2);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    const [first] = debt.toSnapshot().movements;
    expect(() => HostDebt.fromSnapshot({ ...debt.toSnapshot(), movements: [{ ...first!, amount: 0 }] })).toThrow();
  });
});
