import { Payout, PayoutStatus } from '@Contexts/Payments/Domain/Payout/Payout';

const opened = () =>
  Payout.open({
    bookings: [{ bookingId: 'booking-1', amount: 19400 }],
    hostId: 'host-1',
    providerAccountId: 'acct_1',
  });

describe('Payout', () => {
  it('is opened owed, records nothing, and is asked of the provider with its attempt', () => {
    const payout = opened();
    expect(payout.pullDomainEvents()).toEqual([]);
    expect(payout.status).toBe(PayoutStatus.OWED);
    expect(payout.ask()).toEqual({
      hostId: 'host-1',
      reference: 'booking-1',
      bookingIds: ['booking-1'],
      providerAccountId: 'acct_1',
      amount: 19400,
      attempt: 0,
    });
  });

  it('is pending once the provider took it, and records PayoutRequested once', () => {
    const payout = opened();
    payout.requested({ providerPayoutId: 'po_1' });
    expect(payout.status).toBe(PayoutStatus.PENDING);
    expect(payout.ask()).toBeUndefined();
    expect(payout.pullDomainEvents().map(event => event.constructor.name)).toEqual(['PayoutRequestedEvent']);

    payout.requested({ providerPayoutId: 'po_1' });
    expect(payout.pullDomainEvents()).toEqual([]);
  });

  it('is paid only by the provider, for its amount, and records PayoutPaid', () => {
    const payout = opened();
    payout.requested({ providerPayoutId: 'po_1' });
    payout.pullDomainEvents();

    payout.paid({ providerPayoutId: 'po_1', amount: 1 });
    expect(payout.status).toBe(PayoutStatus.PENDING);

    payout.paid({ providerPayoutId: 'po_1', amount: 19400 });
    expect(payout.status).toBe(PayoutStatus.PAID);
    expect(payout.pullDomainEvents().map(event => event.constructor.name)).toEqual(['PayoutPaidEvent']);

    payout.paid({ providerPayoutId: 'po_1', amount: 19400 });
    payout.failed({ providerPayoutId: 'po_1' });
    expect(payout.status).toBe(PayoutStatus.PAID);
    expect(payout.pullDomainEvents()).toEqual([]);
  });

  it('is paid when the provider paid it before this payout heard its id, and ignores a word about another payout', () => {
    const payout = opened();
    payout.paid({ providerPayoutId: 'po_9', amount: 19400 });
    expect(payout.status).toBe(PayoutStatus.PAID);

    const other = opened();
    other.requested({ providerPayoutId: 'po_1' });
    other.paid({ providerPayoutId: 'po_2', amount: 19400 });
    expect(other.status).toBe(PayoutStatus.PENDING);
  });

  it("fails for good on the provider's word, records PayoutFailed, and is never paid after", () => {
    const payout = opened();
    payout.requested({ providerPayoutId: 'po_1' });
    payout.failed({ providerPayoutId: 'po_2' });
    expect(payout.status).toBe(PayoutStatus.PENDING);

    payout.failed({ providerPayoutId: 'po_1' });
    expect(payout.status).toBe(PayoutStatus.FAILED);
    expect(payout.ask()).toBeUndefined();
    expect(payout.pullDomainEvents().map(event => event.constructor.name)).toEqual([
      'PayoutRequestedEvent',
      'PayoutFailedEvent',
    ]);

    payout.paid({ providerPayoutId: 'po_1', amount: 19400 });
    expect(payout.status).toBe(PayoutStatus.FAILED);
    expect(payout.pullDomainEvents()).toEqual([]);
  });

  it("pays several bookings in one payout, told to the provider by the payout's own id", () => {
    const payout = Payout.open({
      bookings: [
        { bookingId: 'booking-1', amount: 19400 },
        { bookingId: 'booking-2', amount: 600 },
      ],
      hostId: 'host-1',
      providerAccountId: 'acct_1',
    });
    expect(payout.amount).toBe(20000);
    expect(payout.reference).toBe(payout.id.value);
    expect(payout.ask()).toEqual(
      expect.objectContaining({ reference: payout.id.value, bookingIds: ['booking-1', 'booking-2'], amount: 20000 }),
    );

    payout.paid({ providerPayoutId: 'po_1', amount: 19400 });
    expect(payout.status).toBe(PayoutStatus.OWED);
    payout.paid({ providerPayoutId: 'po_1', amount: 20000 });
    expect(payout.status).toBe(PayoutStatus.PAID);
  });

  it('is rebuilt from storage without recording anything', () => {
    const payout = opened();
    payout.requested({ providerPayoutId: 'po_1' });
    payout.pullDomainEvents();
    const rebuilt = Payout.fromSnapshot(payout.toSnapshot());
    expect(rebuilt.toSnapshot()).toEqual(payout.toSnapshot());
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });
});
