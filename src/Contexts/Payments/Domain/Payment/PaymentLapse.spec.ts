import { Payment, PaymentStatus } from '@Contexts/Payments/Domain/Payment/Payment';

const underWay = (): Payment => {
  const payment = Payment.due({
    bookingId: 'booking-1',
    listingId: 'listing-1',
    hostId: 'host-1',
    checkIn: '2030-01-01',
    city: 'Lisbon',
    touristTax: 0,
    travellerId: 'traveller-1',
    amount: 23300,
  });
  payment.start({ providerPaymentId: 'pay_1', payUrl: 'https://provider.test/pay/pay_1' });
  return payment;
};

describe('a payment whose booking lapsed', () => {
  it('lapses with it, and what the provider takes afterwards is owed back whole, once', () => {
    const payment = underWay();
    expect(payment.lapse().isFailure()).toBe(false);
    expect(payment.toSnapshot().status).toBe(PaymentStatus.LAPSED);
    expect(payment.refundsOwed()).toEqual([]);

    payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });
    expect(payment.toSnapshot().status).toBe(PaymentStatus.LAPSED);
    expect(payment.refundsOwed()).toEqual([
      {
        refundId: expect.any(String),
        providerPaymentId: 'pay_1',
        amount: 23300,
        bookingId: 'booking-1',
        attempt: 0,
      },
    ]);

    payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });
    expect(payment.pullDomainEvents().filter(event => event.constructor.name === 'RefundOwedEvent')).toHaveLength(1);
  });

  it('is owed back at once when it was paid before the lapse reached it', () => {
    const payment = underWay();
    payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });
    payment.lapse();

    const [owed] = payment.refundsOwed();
    expect(owed).toMatchObject({ amount: 23300 });
    payment.refundRequested({ refundId: owed.refundId, providerRefundId: 're_1' });
    expect(payment.refundsOwed()).toEqual([]);
  });

  it('ignores a word about another payment', () => {
    const payment = underWay();
    payment.lapse();
    payment.providerSucceeded({ providerPaymentId: 'pay_other', fee: 1 });
    expect(payment.refundsOwed()).toEqual([]);
  });
});
