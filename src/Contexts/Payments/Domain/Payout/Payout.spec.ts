import { Payout } from './Payout';

const owed = () => {
  const result = Payout.owe({ bookingId: 'booking-1', hostId: 'host-1', providerAccountId: 'acct_1', amount: 9000 });
  if (result.isFailure()) throw new Error('the payout should be owed');
  return result.data;
};

const answer = (overrides: Record<string, unknown> = {}) => ({
  id: 'po_1',
  account: 'acct_1',
  amount: 9000,
  reference: 'booking-1',
  status: 'pending',
  ...overrides,
});

describe('Payout', () => {
  it('is owed for a whole amount above zero, and records nothing until the provider accepts it', () => {
    const payout = owed();

    expect(payout.status).toBe('owed');
    expect(payout.amount).toBe(9000);
    expect(payout.idempotencyKey).toBe('payout:booking-1:1');
    expect(payout.toSnapshot().requestedAt).toBeNull();
    expect(payout.pullDomainEvents()).toEqual([]);
  });

  it('is refused for an amount that is not a whole number of cents above zero', () => {
    for (const amount of [0, -5, 10.5, '9000', null]) {
      expect(Payout.owe({ bookingId: 'b', hostId: 'h', providerAccountId: 'a', amount }).isFailure()).toBe(true);
    }
  });

  it('is pending once the provider accepts the payout asked for, and records that it was requested', () => {
    const payout = owed();

    const result = payout.requestPayout(answer(), new Date('2026-11-02T10:00:00Z'));

    expect(result.isSuccess()).toBe(true);
    expect(payout.status).toBe('pending');
    expect(payout.providerPayoutId).toBe('po_1');
    expect(payout.toSnapshot().requestedAt).toBe('2026-11-02T10:00:00.000Z');
    const events = payout.pullDomainEvents();
    expect(events.map(event => event.name)).toEqual(['PayoutRequestedEvent']);
  });

  it('refuses an answer about another account, amount, booking or status, and stays owed', () => {
    for (const wrong of [
      answer({ account: 'acct_2' }),
      answer({ amount: 8000 }),
      answer({ reference: 'booking-2' }),
      answer({ status: 'paid' }),
      answer({ id: '' }),
    ]) {
      const payout = owed();
      expect(payout.requestPayout(wrong).isFailure()).toBe(true);
      expect(payout.status).toBe('owed');
    }
  });

  it('is paid when the provider says so, once, and records it', () => {
    const payout = owed();
    payout.requestPayout(answer());

    expect(payout.receivePaid({ amount: 9000 }).isSuccess()).toBe(true);
    expect(payout.status).toBe('paid');
    expect(payout.receivePaid({ amount: 9000 }).isSuccess()).toBe(true);

    const events = payout.pullDomainEvents();
    expect(events.map(event => event.name)).toEqual(['PayoutRequestedEvent', 'PayoutPaidEvent']);
  });

  it('is owed again when the provider says it failed, under its next key, and records nothing', () => {
    const payout = owed();
    payout.requestPayout(answer());

    payout.receiveFailed();

    expect(payout.status).toBe('owed');
    expect(payout.providerPayoutId).toBeNull();
    expect(payout.idempotencyKey).toBe('payout:booking-1:2');
    expect(payout.pullDomainEvents().map(event => event.name)).toEqual(['PayoutRequestedEvent']);
  });

  it('is rebuilt from storage without recording anything', () => {
    const payout = owed();
    payout.requestPayout(answer());
    payout.receivePaid({ amount: 9000 });

    const restored = Payout.fromSnapshot({ ...payout.toSnapshot(), version: 2 });

    expect(restored.status).toBe('paid');
    expect(restored.toSnapshot().paidAt).not.toBeNull();
    expect(restored.pullDomainEvents()).toEqual([]);
  });
});
