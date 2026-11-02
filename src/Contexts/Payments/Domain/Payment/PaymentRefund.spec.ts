import { Payment, PaymentStatus, RefundState } from '@Contexts/Payments/Domain/Payment/Payment';

const paid = (): Payment => {
  const payment = Payment.due({ bookingId: 'booking-1', travellerId: 'traveller-1', amount: 20000 });
  payment.start({ providerPaymentId: 'pay_1', payUrl: 'https://provider.test/pay/pay_1' });
  payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });
  return payment;
};

const events = (payment: Payment): string[] => payment.pullDomainEvents().map(event => event.constructor.name);

describe('the refund of a cancelled booking', () => {
  it('is owed what the cancellation says, pending once asked, and refunded only when the provider says it succeeded', () => {
    const payment = paid();
    payment.pullDomainEvents();
    payment.cancel({ refundable: 15000 });
    expect(payment.refundOwed()).toEqual({
      providerPaymentId: 'pay_1',
      amount: 15000,
      bookingId: 'booking-1',
      attempt: 0,
    });

    payment.refundRequested({ providerRefundId: 're_1' });
    expect(payment.toSnapshot()).toMatchObject({ refund: RefundState.PENDING, refunded: 0 });
    expect(payment.refundOwed()).toBeUndefined();

    payment.refundSucceeded({ providerPaymentId: 'pay_1', providerRefundId: 're_1', amount: 15000 });
    expect(payment.toSnapshot()).toMatchObject({ refund: RefundState.REFUNDED, refunded: 15000 });
    expect(events(payment)).toEqual(['RefundOwedEvent', 'RefundRequestedEvent', 'RefundSucceededEvent']);
  });

  it('is owed again as a new attempt when the provider says it failed', () => {
    const payment = paid();
    payment.cancel({ refundable: 15000 });
    payment.refundRequested({ providerRefundId: 're_1' });
    payment.refundFailed({ providerPaymentId: 'pay_1', providerRefundId: 're_1' });

    expect(payment.refundOwed()).toMatchObject({ amount: 15000, attempt: 1 });
    expect(payment.toSnapshot().refunded).toBe(0);

    payment.refundRequested({ providerRefundId: 're_2' });
    payment.refundSucceeded({ providerPaymentId: 'pay_1', providerRefundId: 're_2', amount: 15000 });
    expect(payment.toSnapshot()).toMatchObject({ refund: RefundState.REFUNDED, refunded: 15000 });
  });

  it('ignores a word about another refund, another amount or a refund not pending', () => {
    const payment = paid();
    payment.cancel({ refundable: 15000 });
    payment.refundRequested({ providerRefundId: 're_1' });

    payment.refundSucceeded({ providerPaymentId: 'pay_1', providerRefundId: 're_other', amount: 15000 });
    payment.refundSucceeded({ providerPaymentId: 'pay_1', providerRefundId: 're_1', amount: 20000 });
    payment.refundFailed({ providerPaymentId: 'pay_other', providerRefundId: 're_1' });
    expect(payment.toSnapshot()).toMatchObject({ refund: RefundState.PENDING, refunded: 0 });
  });

  it('never exceeds what was paid, and a refundable amount of zero owes nothing', () => {
    const over = paid();
    over.cancel({ refundable: 99999 });
    expect(over.refundOwed()?.amount).toBe(20000);

    const none = paid();
    none.cancel({ refundable: 0 });
    expect(none.refundOwed()).toBeUndefined();
    expect(none.toSnapshot().refund).toBeNull();
  });

  it('is owed once: a second cancellation word changes nothing', () => {
    const payment = paid();
    payment.cancel({ refundable: 15000 });
    payment.cancel({ refundable: 5000 });
    expect(payment.refundOwed()?.amount).toBe(15000);
  });

  it('owes nothing for a payment never paid; what the provider takes of it afterwards is owed back whole', () => {
    const payment = Payment.due({ bookingId: 'booking-1', travellerId: 'traveller-1', amount: 20000 });
    payment.start({ providerPaymentId: 'pay_1', payUrl: 'https://provider.test/pay/pay_1' });
    payment.cancel({ refundable: 15000 });
    expect(payment.refundOwed()).toBeUndefined();
    expect(payment.toSnapshot().status).toBe(PaymentStatus.LAPSED);

    payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 1 });
    expect(payment.refundOwed()?.amount).toBe(20000);
  });
});
