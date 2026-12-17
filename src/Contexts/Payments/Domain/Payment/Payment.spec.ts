import { Payment } from './Payment';

const booking = {
  bookingId: 'booking-1',
  travellerId: 'traveller-1',
  listingId: 'listing-1',
  amount: 12000,
  dueBy: '2027-01-01T01:00:00.000Z',
};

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
    payment.receiveSucceeded({ amount: 12000, fee: 360 }, new Date());
    expect(asked(payment).isFailure()).toBe(true);
  });

  it('is paid when the provider says so, with the fee it gave, and records it', () => {
    const payment = due();
    asked(payment);
    payment.pullDomainEvents();

    expect(payment.receiveSucceeded({ amount: 12000, fee: 360 }, new Date()).isFailure()).toBe(false);

    expect(payment.status).toBe('paid');
    expect(payment.fee).toBe(360);
    expect(payment.pullDomainEvents().map(event => event.name)).toEqual(['PaymentSucceededEvent']);
  });

  it('refuses a success for another amount or a fee that is not a whole number of cents', () => {
    const payment = due();
    asked(payment);

    expect(payment.receiveSucceeded({ amount: 1, fee: 360 }, new Date()).isFailure()).toBe(true);
    expect(payment.receiveSucceeded({ amount: 12000, fee: 3.6 }, new Date()).isFailure()).toBe(true);
    expect(payment.receiveSucceeded({ amount: 12000, fee: -1 }, new Date()).isFailure()).toBe(true);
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
    expect(payment.receiveSucceeded({ amount: 12000, fee: 0 }, new Date()).isFailure()).toBe(false);
    expect(payment.status).toBe('due');
  });

  it('follows the booking total while it is due, and keeps its amount once under way', () => {
    const payment = due();
    const stay = { checkIn: '2027-01-02', touristTax: 800 };
    expect(payment.reprice(15000, stay, new Date()).isFailure()).toBe(false);
    expect(payment.amount).toBe(15000);
    expect(payment.reprice(0, stay, new Date()).isFailure()).toBe(true);

    asked(payment);
    payment.reprice(16000, { checkIn: '2027-01-09', touristTax: 1600 }, new Date());
    expect(payment.amount).toBe(15000);
    // The stay moved before the move reached Payments (ADR 141): the payout waits for the new check-in; what was paid stays.
    expect(payment.checkIn).toBe('2027-01-09');
    expect(payment.touristTax).toBe(800);
    expect(payment.refunds).toEqual([]);
  });

  it('is asked of the provider only at the total Booking states now, never at one a move left behind (ADR 156)', () => {
    const payment = due();
    expect(payment.checkFollows(payment.amount).isSuccess()).toBe(true);
    expect(payment.checkFollows(null).isSuccess()).toBe(true);
    const moved = payment.checkFollows(payment.amount + 3000);
    expect((moved.error as { type?: string }).type).toBe('PaymentTotalChanged');
    expect((payment.checkFollows(payment.amount - 1).error as { type?: string }).type).toBe('PaymentTotalChanged');
    payment.reprice(payment.amount + 3000, { checkIn: '2027-01-02', touristTax: 0 }, new Date());
    expect(payment.checkFollows(payment.amount).isSuccess()).toBe(true);
  });

  it('owes back what a stay moved to a lower total no longer costs, once its payment started succeeds (ADR 141)', () => {
    const underWay = due();
    underWay.reprice(15000, { checkIn: '2027-01-02', touristTax: 0 }, new Date());
    asked(underWay);
    underWay.reprice(11000, { checkIn: '2027-01-02', touristTax: 0 }, new Date('2026-12-20T10:00:00Z'));
    expect(underWay.refunds).toEqual([]);
    expect(underWay.receiveSucceeded({ amount: 15000, fee: 300 }, new Date()).isSuccess()).toBe(true);
    expect(underWay.refunds).toEqual([expect.objectContaining({ amount: 4000, by: null, status: 'owed' })]);

    // Paid already: owed at once. A cancellation after it still owes its own refund, never more than was paid.
    const paid = due();
    paid.reprice(15000, { checkIn: '2027-01-02', touristTax: 0 }, new Date());
    asked(paid);
    paid.receiveSucceeded({ amount: 15000, fee: 300 }, new Date());
    paid.reprice(14000, { checkIn: '2027-01-02', touristTax: 0 }, new Date('2026-12-20T10:00:00Z'));
    expect(paid.refunds.map(refund => refund.amount)).toEqual([1000]);
    paid.cancel(20000, new Date('2026-12-21T10:00:00Z'));
    expect(paid.refunds.map(refund => refund.amount)).toEqual([1000, 14000]);
  });

  it('follows the new stay while it is due: its check-in and the tourist tax it carries (ADR 42)', () => {
    const payment = due();
    payment.reprice(15000, { checkIn: '2027-02-10', touristTax: 1200 }, new Date());
    expect(payment.checkIn).toBe('2027-02-10');
    expect(payment.touristTax).toBe(1200);
  });

  it('is read back from its snapshot without recording anything', () => {
    const payment = due();
    asked(payment);
    const restored = Payment.fromSnapshot({ ...payment.toSnapshot(), version: 3 });

    expect(restored.status).toBe('pending');
    expect(restored.providerPaymentId).toBe('pay_1');
    expect(restored.pullDomainEvents()).toEqual([]);
  });

  it("waits for the traveller's action at the page the provider names, and records it", () => {
    const payment = due();
    asked(payment);
    payment.pullDomainEvents();

    expect(payment.receiveRequiresAction({ amount: 12000, actionUrl: 'https://bank.test/act/pay_1' }).isFailure()).toBe(
      false,
    );

    expect(payment.status).toBe('requires_action');
    expect(payment.actionUrl).toBe('https://bank.test/act/pay_1');
    expect(payment.payUrl).toBe('https://provider.test/pay/pay_1');
    expect(payment.pullDomainEvents()).toEqual([
      expect.objectContaining({
        name: 'PaymentRequiresActionEvent',
        payload: expect.objectContaining({
          providerPaymentId: 'pay_1',
          actionUrl: 'https://bank.test/act/pay_1',
        }),
      }),
    ]);
  });

  it('refuses an action for another amount or with no page to act on, and changes nothing', () => {
    const payment = due();
    asked(payment);

    expect(payment.receiveRequiresAction({ amount: 1, actionUrl: 'https://bank.test/act' }).isFailure()).toBe(true);
    expect(payment.receiveRequiresAction({ amount: 12000, actionUrl: '' }).isFailure()).toBe(true);
    expect(payment.receiveRequiresAction({ amount: 12000, actionUrl: undefined }).isFailure()).toBe(true);
    expect(payment.status).toBe('pending');
    expect(payment.actionUrl).toBeNull();
  });

  it('is nothing new for an action that is not about a payment under way, or one already waiting', () => {
    const payment = due();
    expect(payment.receiveRequiresAction({ actionUrl: 'https://bank.test/act' }).isFailure()).toBe(false);
    expect(payment.status).toBe('due');

    asked(payment);
    payment.receiveRequiresAction({ actionUrl: 'https://bank.test/act/1' });
    payment.pullDomainEvents();
    expect(payment.receiveRequiresAction({ actionUrl: 'https://bank.test/act/2' }).isFailure()).toBe(false);
    expect(payment.actionUrl).toBe('https://bank.test/act/1');
    expect(payment.pullDomainEvents()).toEqual([]);
  });

  it("is not started again while it waits for the traveller's action", () => {
    const payment = due();
    asked(payment);
    payment.receiveRequiresAction({ amount: 12000, actionUrl: 'https://bank.test/act' });

    expect(asked(payment).isFailure()).toBe(true);
    expect(payment.providerPaymentId).toBe('pay_1');
  });

  it('is paid when the provider says so after the traveller acted, and forgets the page to act on', () => {
    const payment = due();
    asked(payment);
    payment.receiveRequiresAction({ amount: 12000, actionUrl: 'https://bank.test/act' });

    expect(payment.receiveSucceeded({ amount: 12000, fee: 360 }, new Date()).isFailure()).toBe(false);

    expect(payment.status).toBe('paid');
    expect(payment.actionUrl).toBeNull();
    expect(payment.fee).toBe(360);
  });

  it('is due again when the provider says the payment failed after the traveller acted, with a new attempt', () => {
    const payment = due();
    asked(payment);
    payment.receiveRequiresAction({ amount: 12000, actionUrl: 'https://bank.test/act' });
    const firstKey = payment.providerIdempotencyKey;
    payment.pullDomainEvents();

    payment.receiveFailed('authentication failed');

    expect(payment.status).toBe('due');
    expect(payment.actionUrl).toBeNull();
    expect(payment.providerIdempotencyKey).not.toBe(firstKey);
    expect(payment.pullDomainEvents()[0]?.name).toBe('PaymentFailedEvent');
  });

  it('keeps the page to act on through its snapshot', () => {
    const payment = due();
    asked(payment);
    payment.receiveRequiresAction({ amount: 12000, actionUrl: 'https://bank.test/act' });
    const restored = Payment.fromSnapshot({ ...payment.toSnapshot(), version: 4 });

    expect(restored.status).toBe('requires_action');
    expect(restored.actionUrl).toBe('https://bank.test/act');
    expect(restored.pullDomainEvents()).toEqual([]);
  });
});
