import { Payment } from './Payment';

const booking = { bookingId: 'booking-1', travellerId: 'traveller-1', amount: 12000 };

function due(): Payment {
  const result = Payment.due(booking);
  if (result.isFailure()) throw new Error('the payment should be due');
  return result.data;
}

function asked(payment: Payment, id = 'pay_1') {
  return payment.start({
    id,
    amount: payment.amount,
    reference: booking.bookingId,
    status: 'requires_payment',
    payUrl: `https://provider.test/pay/${id}`,
  });
}

describe('Payment', () => {
  it('is due for what the booking owes, and records that it is due', () => {
    const payment = due();

    expect(payment.status).toBe('due');
    expect(payment.amount).toBe(12000);
    expect(payment.fee).toBe(0);
    const events = payment.pullDomainEvents();
    expect(events.map(event => event.name)).toEqual(['PaymentDueEvent']);
    expect(events[0]?.payload).toMatchObject({ bookingId: 'booking-1', travellerId: 'traveller-1', amount: 12000 });
  });

  it('refuses an amount that is not a whole number of cents above zero', () => {
    expect(Payment.due({ ...booking, amount: 0 }).isFailure()).toBe(true);
    expect(Payment.due({ ...booking, amount: 10.5 }).isFailure()).toBe(true);
    expect(Payment.due({ ...booking, amount: '12000' }).isFailure()).toBe(true);
  });

  it('is paid by the traveller only', () => {
    const payment = due();

    expect(payment.checkPayBy('traveller-1').isFailure()).toBe(false);
    expect(payment.checkPayBy('someone-else').isFailure()).toBe(true);
  });

  it('starts at the provider when its answer is the payment asked for, and records it', () => {
    const payment = due();
    payment.pullDomainEvents();

    expect(asked(payment).isFailure()).toBe(false);

    expect(payment.status).toBe('pending');
    expect(payment.providerPaymentId).toBe('pay_1');
    expect(payment.payUrl).toBe('https://provider.test/pay/pay_1');
    expect(payment.pullDomainEvents().map(event => event.name)).toEqual(['PaymentStartedEvent']);
  });

  it('refuses a provider answer that is not the payment asked for, and changes nothing', () => {
    const payment = due();

    expect(
      payment
        .start({ id: 'pay_1', amount: 999, reference: 'booking-1', status: 'requires_payment', payUrl: 'x' })
        .isFailure(),
    ).toBe(true);
    expect(
      payment
        .start({ id: 'pay_1', amount: 12000, reference: 'other', status: 'requires_payment', payUrl: 'x' })
        .isFailure(),
    ).toBe(true);
    expect(
      payment.start({ id: 'pay_1', amount: 12000, reference: 'booking-1', status: 'paid', payUrl: 'x' }).isFailure(),
    ).toBe(true);
    expect(
      payment
        .start({ id: 'pay_1', amount: 12000, reference: 'booking-1', status: 'requires_payment', payUrl: '' })
        .isFailure(),
    ).toBe(true);
    expect(
      payment
        .start({ id: '', amount: 12000, reference: 'booking-1', status: 'requires_payment', payUrl: 'x' })
        .isFailure(),
    ).toBe(true);
    expect(payment.status).toBe('due');
  });

  it('is not started again while a payment is under way, and is refused once paid', () => {
    const payment = due();
    asked(payment);

    expect(asked(payment).isFailure()).toBe(true);
    payment.receiveSucceeded({ amount: 12000, fee: 360 });
    expect(asked(payment).isFailure()).toBe(true);
  });

  it('is paid when the provider says so, with the fee it gave, and records it', () => {
    const payment = due();
    asked(payment);
    payment.pullDomainEvents();

    expect(payment.receiveSucceeded({ amount: 12000, fee: 360 }).isFailure()).toBe(false);

    expect(payment.status).toBe('paid');
    expect(payment.fee).toBe(360);
    expect(payment.pullDomainEvents().map(event => event.name)).toEqual(['PaymentSucceededEvent']);
  });

  it('refuses a success for another amount or a fee that is not a whole number of cents', () => {
    const payment = due();
    asked(payment);

    expect(payment.receiveSucceeded({ amount: 1, fee: 360 }).isFailure()).toBe(true);
    expect(payment.receiveSucceeded({ amount: 12000, fee: 3.6 }).isFailure()).toBe(true);
    expect(payment.receiveSucceeded({ amount: 12000, fee: -1 }).isFailure()).toBe(true);
    expect(payment.status).toBe('pending');
  });

  it('is due again when the provider says the payment failed, and the next payment is an attempt of its own', () => {
    const payment = due();
    asked(payment);
    const firstKey = payment.providerIdempotencyKey;
    payment.pullDomainEvents();

    payment.receiveFailed('card declined');

    expect(payment.status).toBe('due');
    expect(payment.providerPaymentId).toBeNull();
    expect(payment.pullDomainEvents()[0]?.payload).toMatchObject({ reason: 'card declined' });
    expect(payment.providerIdempotencyKey).not.toBe(firstKey);
  });

  it('keys each provider request by the attempt, so a retry of one attempt asks the same question', () => {
    const payment = due();
    expect(payment.providerIdempotencyKey).toBe(payment.providerIdempotencyKey);
  });

  it('ignores a failure or a success that is not about the payment under way', () => {
    const payment = due();
    payment.receiveFailed('nothing under way');
    expect(payment.status).toBe('due');
    expect(payment.receiveSucceeded({ amount: 12000, fee: 0 }).isFailure()).toBe(false);
    expect(payment.status).toBe('due');
  });

  it('follows the booking total while it is due, and keeps its amount once under way', () => {
    const payment = due();
    expect(payment.reprice(15000).isFailure()).toBe(false);
    expect(payment.amount).toBe(15000);
    expect(payment.reprice(0).isFailure()).toBe(true);

    asked(payment);
    payment.reprice(16000);
    expect(payment.amount).toBe(15000);
  });

  it('is read back from its snapshot without recording anything', () => {
    const payment = due();
    asked(payment);
    const restored = Payment.fromSnapshot({ ...payment.toSnapshot(), version: 3 });

    expect(restored.status).toBe('pending');
    expect(restored.providerPaymentId).toBe('pay_1');
    expect(restored.pullDomainEvents()).toEqual([]);
  });
});
