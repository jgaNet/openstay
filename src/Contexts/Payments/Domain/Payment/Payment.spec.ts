import { Payment, PaymentStatus } from '@Contexts/Payments/Domain/Payment/Payment';

const due = () => {
  const payment = Payment.due({ bookingId: 'booking-1', travellerId: 'traveller-1', amount: 22500 });
  payment.pullDomainEvents();
  return payment;
};

const started = (payment: Payment) => {
  payment.start({ providerPaymentId: 'pay_1', payUrl: 'https://provider.test/pay/pay_1' });
  payment.pullDomainEvents();
  return payment;
};

describe('Payment', () => {
  it('is due for the booking total from the moment it is made, and records that', () => {
    const payment = Payment.due({ bookingId: 'booking-1', travellerId: 'traveller-1', amount: 22500 });

    expect(payment.toSnapshot()).toMatchObject({
      status: PaymentStatus.DUE,
      amount: 22500,
      fee: 0,
      providerPaymentId: null,
    });
    expect(payment.pullDomainEvents().map(event => event.payload)).toEqual([
      expect.objectContaining({ bookingId: 'booking-1', travellerId: 'traveller-1', amount: 22500 }),
    ]);
  });

  it('is under way once the provider took its start, and gives the same payment back while it is', () => {
    const payment = started(due());

    expect(payment.toSnapshot().status).toBe(PaymentStatus.PENDING);
    expect(payment.underWay()).toEqual({ paymentId: 'pay_1', payUrl: 'https://provider.test/pay/pay_1' });
  });

  it('cannot be started again once it is under way', () => {
    const payment = started(due());

    expect(payment.start({ providerPaymentId: 'pay_2', payUrl: 'https://provider.test/pay/pay_2' }).isFailure()).toBe(
      true,
    );
    expect(payment.underWay()?.paymentId).toBe('pay_1');
  });

  it('is paid only by the provider saying so for the payment under way, with the fee as it gave it', () => {
    const payment = started(due());

    expect(payment.providerSucceeded({ providerPaymentId: 'pay_9', fee: 1 }).isSuccess()).toBe(true);
    expect(payment.isPaid()).toBe(false);

    expect(payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 317 }).isSuccess()).toBe(true);
    expect(payment.isPaid()).toBe(true);
    expect(payment.toSnapshot()).toMatchObject({ status: PaymentStatus.PAID, fee: 317 });
    expect(payment.pullDomainEvents().map(event => event.constructor.name)).toEqual(['PaymentSucceededEvent']);
  });

  it('is due again when the provider says the payment under way failed, and carries no provider payment then', () => {
    const payment = started(due());

    payment.providerFailed({ providerPaymentId: 'pay_1', reason: 'card declined' });

    expect(payment.toSnapshot()).toMatchObject({ status: PaymentStatus.DUE, providerPaymentId: null, payUrl: null });
    expect(payment.underWay()).toBeUndefined();
  });

  it('ignores a failure or a success about a payment that is not the one under way', () => {
    const payment = started(due());
    payment.providerFailed({ providerPaymentId: 'pay_1', reason: 'card declined' });

    expect(payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 317 }).isSuccess()).toBe(true);
    expect(payment.isPaid()).toBe(false);
    expect(payment.pullDomainEvents().map(event => event.constructor.name)).toEqual(['PaymentFailedEvent']);
  });
});
