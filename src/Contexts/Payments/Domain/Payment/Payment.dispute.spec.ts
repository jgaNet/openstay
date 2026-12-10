import { Payment } from './Payment';
import { InvalidProviderDispute } from './PaymentExceptions';

const booking = {
  bookingId: 'booking-1',
  travellerId: 'traveller-1',
  listingId: 'listing-1',
  amount: 12000,
  dueBy: '2027-01-01T01:00:00.000Z',
};

/** A payment the provider said succeeded, with its host and stay, so that a payout is owed for it once the stay begins. */
function paid(): Payment {
  const due = Payment.due({ ...booking, hostId: 'host-1', checkIn: '2027-02-01', city: 'Lisbon' });
  if (due.isFailure()) throw new Error('the payment should be due');
  const payment = due.data;
  payment.start({
    id: 'pay_1',
    amount: booking.amount,
    reference: booking.bookingId,
    status: 'requires_payment',
    payUrl: 'https://provider.test/pay/pay_1',
  });
  payment.receiveSucceeded({ amount: booking.amount, fee: 360 }, new Date());
  return payment;
}

const dispute = (overrides: Record<string, unknown> = {}) => ({
  id: 'dp_1',
  amount: booking.amount,
  outcome: 'won',
  ...overrides,
});

describe('Payment disputes', () => {
  it('reads disputed while the dispute is open, and holds the host payout', () => {
    const payment = paid();

    const opened = payment.openDispute(dispute());

    expect(opened.isFailure()).toBe(false);
    expect(payment.disputed).toBe(true);
    expect(payment.disputeOutcome).toBeNull();
    expect(payment.payoutHeld).toBe(true);
    expect(payment.hostPayoutOn('2027-02-01')).toBe(0);
    const events = payment.pullDomainEvents();
    expect(events.map(event => event.name)).toContain('DisputeOpenedEvent');
    expect(events.find(event => event.name === 'DisputeOpenedEvent')?.payload).toMatchObject({
      bookingId: 'booking-1',
      disputeId: 'dp_1',
      amount: 12000,
    });
  });

  it('releases the payout when the dispute is won, and reads the outcome', () => {
    const payment = paid();
    payment.openDispute(dispute());
    payment.pullDomainEvents();

    const closed = payment.closeDispute(dispute({ outcome: 'won' }));

    expect(closed.isFailure()).toBe(false);
    expect(payment.disputed).toBe(false);
    expect(payment.disputeOutcome).toBe('won');
    expect(payment.payoutHeld).toBe(false);
    expect(payment.hostPayoutOn('2027-02-01')).toBe(12000 - 360);
    expect(payment.pullDomainEvents().map(event => event.name)).toEqual(['DisputeClosedEvent']);
  });

  it('holds the payout for good when the dispute is lost', () => {
    const payment = paid();
    payment.openDispute(dispute());

    payment.closeDispute(dispute({ outcome: 'lost' }));

    expect(payment.disputed).toBe(false);
    expect(payment.disputeOutcome).toBe('lost');
    expect(payment.payoutHeld).toBe(true);
    expect(payment.hostPayoutOn('2027-02-01')).toBe(0);
  });

  it('changes nothing for a dispute already known, open or closed', () => {
    const payment = paid();
    payment.openDispute(dispute());
    payment.pullDomainEvents();

    payment.openDispute(dispute());
    expect(payment.pullDomainEvents()).toEqual([]);

    payment.closeDispute(dispute({ outcome: 'won' }));
    payment.pullDomainEvents();
    payment.closeDispute(dispute({ outcome: 'won' }));
    payment.openDispute(dispute());
    expect(payment.disputed).toBe(false);
    expect(payment.disputeOutcome).toBe('won');
    expect(payment.pullDomainEvents()).toEqual([]);
  });

  it('opens and closes a dispute whose opening never came, so that its outcome is kept', () => {
    const payment = paid();
    payment.pullDomainEvents();

    const closed = payment.closeDispute(dispute({ outcome: 'lost' }));

    expect(closed.isFailure()).toBe(false);
    expect(payment.disputeOutcome).toBe('lost');
    expect(payment.pullDomainEvents().map(event => event.name)).toEqual(['DisputeOpenedEvent', 'DisputeClosedEvent']);
  });

  it('refuses a dispute on a payment that is not paid', () => {
    const due = Payment.due({ ...booking });
    if (due.isFailure()) throw new Error('the payment should be due');

    const opened = due.data.openDispute(dispute());

    expect(opened.isFailure()).toBe(true);
    expect(opened.isFailure() && opened.error).toBeInstanceOf(InvalidProviderDispute);
    expect(due.data.disputed).toBe(false);
  });

  it('refuses an outcome that is neither won nor lost, and an amount that is not a part of the payment', () => {
    const payment = paid();
    payment.openDispute(dispute());

    expect(payment.closeDispute(dispute({ outcome: 'maybe' })).isFailure()).toBe(true);
    expect(payment.openDispute(dispute({ id: 'dp_2', amount: 0 })).isFailure()).toBe(true);
    expect(payment.openDispute(dispute({ id: 'dp_2', amount: 12001 })).isFailure()).toBe(true);
    expect(payment.disputed).toBe(true);
  });

  it('keeps the dispute through a restore from storage', () => {
    const payment = paid();
    payment.openDispute(dispute());
    payment.closeDispute(dispute({ outcome: 'lost' }));

    const restored = Payment.fromSnapshot({ ...payment.toSnapshot(), version: 5 });

    expect(restored.disputed).toBe(false);
    expect(restored.disputeOutcome).toBe('lost');
    expect(restored.payoutHeld).toBe(true);
  });
});
