import { Payment } from './Payment';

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

describe('A card payment is paid out once its arrival is settled, and held by an undecided claim (ADR 118)', () => {
  it('waits for the arrival: a new payment is not released, and is released once, presumed or not', () => {
    const payment = paid();
    expect(payment.released).toBe(false);
    payment.pullDomainEvents();

    payment.release(true, new Date('2027-02-02T15:00:00Z'));
    payment.release(false, new Date('2027-02-02T16:00:00Z'));
    expect(payment.released).toBe(true);
    const events = payment.pullDomainEvents();
    expect(events.map(event => event.name)).toEqual(['PaymentReleasedEvent']);
    expect(events[0].payload).toMatchObject({ bookingId: 'booking-1', presumed: true });
  });

  it('holds the payout while a claim is undecided, and lifts the hold when that claim is decided', () => {
    const payment = paid();
    payment.release(false, new Date('2027-02-01T16:00:00Z'));
    payment.pullDomainEvents();

    payment.holdForClaim('claim-1');
    payment.holdForClaim('claim-1');
    expect(payment.payoutHeld).toBe(true);
    expect(payment.hostPayoutOn('2027-02-01')).toBe(0);

    payment.liftClaimHold('claim-2');
    expect(payment.payoutHeld).toBe(true);
    payment.liftClaimHold('claim-1');
    expect(payment.payoutHeld).toBe(false);
    expect(payment.pullDomainEvents().map(event => event.name)).toEqual(['PaymentHeldEvent', 'PaymentHoldLiftedEvent']);
  });

  it('keeps the release and the hold when rebuilt from storage', () => {
    const payment = paid();
    payment.release(false, new Date('2027-02-01T16:00:00Z'));
    payment.holdForClaim('claim-1');
    const read = Payment.fromSnapshot(payment.toSnapshot());
    expect(read.released).toBe(true);
    expect(read.payoutHeld).toBe(true);
  });
});
