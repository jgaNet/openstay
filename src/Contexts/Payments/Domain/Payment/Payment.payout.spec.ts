import { Payment } from './Payment';

const DUE = {
  bookingId: 'booking-1',
  travellerId: 'traveller-1',
  listingId: 'listing-1',
  hostId: 'host-1',
  checkIn: '2026-11-10',
  amount: 30000,
  dueBy: '2026-11-03T10:00:00.000Z',
};

/** A payment paid in full, with the provider's fee of `fee` cents (ADR 37). */
function paid(fee = 0, overrides: Partial<typeof DUE> = {}): Payment {
  const created = Payment.due({ ...DUE, ...overrides });
  if (created.isFailure()) throw new Error('the payment should be due');
  const payment = created.data;
  const started = payment.start({
    id: 'pay_1',
    amount: payment.amount,
    reference: 'booking-1',
    status: 'requires_payment',
    payUrl: 'https://provider.test/pay/pay_1',
  });
  if (started.isFailure()) throw new Error('the payment should start');
  payment.receiveSucceeded({ amount: payment.amount, fee }, new Date());
  return payment;
}

describe('Payment: what the host is owed (ADR 37)', () => {
  it('owes the host nothing until the payment is paid', () => {
    const created = Payment.due(DUE);
    if (created.isFailure()) throw new Error('the payment should be due');

    expect(created.data.hostPayoutOn('2026-11-10')).toBe(0);
  });

  it('owes the host what was paid, less the provider fee, from the first night on, in UTC', () => {
    const payment = paid(900);

    expect(payment.hostPayoutOn('2026-11-09')).toBe(0);
    expect(payment.hostPayoutOn('2026-11-10')).toBe(29100);
    expect(payment.hostPayoutOn('2026-12-01')).toBe(29100);
  });

  it('takes every refund off what the host is owed, owed or made alike, and never less than nothing', () => {
    const payment = paid(900);
    payment.refundByHost({ amount: 5000, reason: 'a broken lamp', by: 'host-1', payoutOpened: false }, new Date());

    expect(payment.hostPayoutOn('2026-11-10')).toBe(24100);
    payment.refundByHost({ amount: 24100, reason: 'the rest', by: 'host-1', payoutOpened: false }, new Date());
    expect(payment.hostPayoutOn('2026-11-10')).toBe(0);
  });

  it('owes the host nothing for a booking that lapsed and was refunded in full', () => {
    const created = Payment.due(DUE);
    if (created.isFailure()) throw new Error('the payment should be due');
    const payment = created.data;
    payment.lapse(new Date('2026-11-03T11:00:00Z'));
    payment.start({
      id: 'pay_late',
      amount: payment.amount,
      reference: 'booking-1',
      status: 'requires_payment',
      payUrl: 'https://provider.test/pay/pay_late',
    });

    payment.receiveSucceeded({ amount: payment.amount, fee: 0 }, new Date('2026-11-03T12:00:00Z'));

    expect(payment.refunds.map(refund => refund.amount)).toEqual([30000]);
    expect(payment.hostPayoutOn('2026-11-10')).toBe(0);
  });

  it('owes nothing for a payment opened before check-ins and hosts were kept with it', () => {
    const created = Payment.due({
      bookingId: DUE.bookingId,
      travellerId: DUE.travellerId,
      listingId: DUE.listingId,
      amount: DUE.amount,
      dueBy: DUE.dueBy,
    });
    if (created.isFailure()) throw new Error('the payment should be due');
    const payment = created.data;
    payment.start({
      id: 'pay_1',
      amount: payment.amount,
      reference: 'booking-1',
      status: 'requires_payment',
      payUrl: 'https://provider.test/pay/pay_1',
    });
    payment.receiveSucceeded({ amount: payment.amount, fee: 0 }, new Date());

    expect(payment.hostPayoutOn('2026-12-01')).toBe(0);
    expect(payment.hostId).toBeNull();
    expect(payment.checkIn).toBeNull();
  });
});
