import { Payment, PaymentStatus } from '@Contexts/Payments/Domain/Payment/Payment';

const due = () => {
  const payment = Payment.due({
    bookingId: 'booking-1',
    listingId: 'listing-1',
    hostId: 'host-1',
    checkIn: '2030-01-01',
    city: 'Lisbon',
    touristTax: 0,
    travellerId: 'traveller-1',
    amount: 22500,
  });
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
    const payment = Payment.due({
      bookingId: 'booking-1',
      listingId: 'listing-1',
      hostId: 'host-1',
      checkIn: '2030-01-01',
      city: 'Lisbon',
      touristTax: 0,
      travellerId: 'traveller-1',
      amount: 22500,
    });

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
    expect(payment.underWay()).toEqual({
      paymentId: 'pay_1',
      payUrl: 'https://provider.test/pay/pay_1',
      actionUrl: null,
    });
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

  it('waits for the traveller to act when the provider says so, with the url where they act, and records it', () => {
    const payment = started(due());

    expect(
      payment.requiresAction({ providerPaymentId: 'pay_1', actionUrl: 'https://bank.test/act/1' }).isSuccess(),
    ).toBe(true);

    expect(payment.toSnapshot()).toMatchObject({
      status: PaymentStatus.REQUIRES_ACTION,
      providerPaymentId: 'pay_1',
      actionUrl: 'https://bank.test/act/1',
    });
    expect(payment.underWay()).toEqual({
      paymentId: 'pay_1',
      payUrl: 'https://provider.test/pay/pay_1',
      actionUrl: 'https://bank.test/act/1',
    });
    expect(payment.pullDomainEvents().map(event => event.constructor.name)).toEqual(['PaymentRequiresActionEvent']);
  });

  it('ignores a request for action that is not for the payment under way, or that comes once it waits for action', () => {
    const payment = started(due());

    payment.requiresAction({ providerPaymentId: 'pay_9', actionUrl: 'https://bank.test/act/9' });
    expect(payment.toSnapshot().status).toBe(PaymentStatus.PENDING);

    payment.requiresAction({ providerPaymentId: 'pay_1', actionUrl: 'https://bank.test/act/1' });
    payment.requiresAction({ providerPaymentId: 'pay_1', actionUrl: 'https://bank.test/act/2' });
    expect(payment.toSnapshot()).toMatchObject({ actionUrl: 'https://bank.test/act/1' });
    expect(payment.pullDomainEvents().map(event => event.constructor.name)).toEqual(['PaymentRequiresActionEvent']);
  });

  it('is paid by the provider saying so after the traveller acted, and no longer has an action url', () => {
    const payment = started(due());
    payment.requiresAction({ providerPaymentId: 'pay_1', actionUrl: 'https://bank.test/act/1' });
    payment.pullDomainEvents();

    payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 317 });

    expect(payment.toSnapshot()).toMatchObject({ status: PaymentStatus.PAID, fee: 317, actionUrl: null });
  });

  it('is due again when the provider says the payment failed after the traveller was asked to act', () => {
    const payment = started(due());
    payment.requiresAction({ providerPaymentId: 'pay_1', actionUrl: 'https://bank.test/act/1' });

    payment.providerFailed({ providerPaymentId: 'pay_1', reason: 'declined' });

    expect(payment.toSnapshot()).toMatchObject({
      status: PaymentStatus.DUE,
      providerPaymentId: null,
      payUrl: null,
      actionUrl: null,
    });
    expect(payment.underWay()).toBeUndefined();
  });
});
