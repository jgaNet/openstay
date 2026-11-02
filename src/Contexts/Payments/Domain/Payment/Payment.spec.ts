import { PaymentStatus } from '@Contexts/Payments/Domain/Payment/PaymentStatus';
import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';

const BOOKING = 'booking-1';
const TOTAL = 48_000;

function owed(): Payment {
  const due = Payment.due({ bookingId: BOOKING, payerId: 'tomas', amount: TOTAL });
  if (due.isFailure()) throw due.error;
  return due.data;
}

function underWay(payment: Payment): Payment {
  const started = payment.start({
    providerPaymentId: 'pay_1',
    payUrl: 'https://provider.test/pay/pay_1',
    providerStatus: 'requires_payment',
    amount: TOTAL,
  });
  if (started.isFailure()) throw started.error;
  return payment;
}

describe('Payment', () => {
  it('is due for the total of its booking, and records that it is due', () => {
    const payment = owed();

    expect(payment.status).toBe(PaymentStatus.DUE);
    expect(payment.pullDomainEvents()).toEqual([expect.objectContaining({ name: 'PaymentDueEvent' })]);
  });

  it('refuses a total that is not a whole, not negative, amount of cents', () => {
    expect(Payment.due({ bookingId: BOOKING, payerId: 'tomas', amount: 10.5 }).isFailure()).toBe(true);
    expect(Payment.due({ bookingId: BOOKING, payerId: 'tomas', amount: -1 }).isFailure()).toBe(true);
  });

  it('is under way once the provider opened it, and gives the same one back while it is', () => {
    const payment = underWay(owed());

    expect(payment.status).toBe(PaymentStatus.PENDING);
    expect(payment.underWay()).toEqual({ paymentId: 'pay_1', payUrl: 'https://provider.test/pay/pay_1' });
    expect(payment.nextAttempt()).toBe(2);
  });

  it('refuses a provider payment for another amount, or one that is not requiring payment', () => {
    const payment = owed();
    const wrongAmount = payment.start({
      providerPaymentId: 'pay_1',
      payUrl: 'https://provider.test/pay/pay_1',
      providerStatus: 'requires_payment',
      amount: TOTAL + 1,
    });
    const wrongStatus = payment.start({
      providerPaymentId: 'pay_1',
      payUrl: 'https://provider.test/pay/pay_1',
      providerStatus: 'succeeded',
      amount: TOTAL,
    });

    expect(wrongAmount.isFailure()).toBe(true);
    expect(wrongStatus.isFailure()).toBe(true);
    expect(payment.status).toBe(PaymentStatus.DUE);
  });

  it('is paid when the provider says so, with the fee it gave, once', () => {
    const payment = underWay(owed());
    payment.pullDomainEvents();

    expect(payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 480 }).isSuccess()).toBe(true);
    expect(payment.status).toBe(PaymentStatus.PAID);
    expect(payment.fee).toBe(480);
    expect(payment.pullDomainEvents()).toEqual([expect.objectContaining({ name: 'PaymentSucceededEvent' })]);

    expect(payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 999 }).isSuccess()).toBe(true);
    expect(payment.fee).toBe(480);
    expect(payment.pullDomainEvents()).toEqual([]);
  });

  it('is due again when the provider says the payment under way failed', () => {
    const payment = underWay(owed());
    payment.pullDomainEvents();

    payment.providerFailed({ providerPaymentId: 'pay_1', reason: 'declined' });
    expect(payment.status).toBe(PaymentStatus.DUE);
    expect(payment.underWay()).toBeNull();
    expect(payment.pullDomainEvents()).toEqual([expect.objectContaining({ name: 'PaymentFailedEvent' })]);
  });

  it('ignores a word about a payment it did not give, and refuses a fee that is not a whole number', () => {
    const payment = underWay(owed());
    payment.pullDomainEvents();

    expect(payment.providerSucceeded({ providerPaymentId: 'pay_9', fee: 480 }).isSuccess()).toBe(true);
    expect(payment.status).toBe(PaymentStatus.PENDING);
    expect(payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 4.8 }).isFailure()).toBe(true);
    expect(payment.status).toBe(PaymentStatus.PENDING);
  });

  it('is rebuilt from storage without recording anything', () => {
    const payment = underWay(owed());
    const restored = Payment.fromSnapshot({ ...payment.toSnapshot(), version: 1 });

    expect(restored.status).toBe(PaymentStatus.PENDING);
    expect(restored.underWay()).toEqual({ paymentId: 'pay_1', payUrl: 'https://provider.test/pay/pay_1' });
    expect(restored.pullDomainEvents()).toEqual([]);
  });
});
