import { Payment } from './Payment';
import { InvalidProviderRefund } from './PaymentExceptions';

const booking = {
  bookingId: 'booking-1',
  travellerId: 'traveller-1',
  amount: 12000,
  dueBy: '2027-01-01T01:00:00.000Z',
};

function due(): Payment {
  const result = Payment.due(booking);
  if (result.isFailure()) throw new Error('the payment should be due');
  return result.data;
}

/** A payment under way at the provider, as the provider answered it. */
function pending(payment: Payment): Payment {
  const started = payment.start({
    id: 'pay_1',
    amount: payment.amount,
    reference: booking.bookingId,
    status: 'requires_payment',
    payUrl: 'https://provider.test/pay/pay_1',
  });
  if (started.isFailure()) throw new Error('the payment should start');
  return payment;
}

/** A payment the provider said succeeded. */
function paid(payment: Payment): Payment {
  pending(payment);
  const succeeded = payment.receiveSucceeded({ amount: booking.amount, fee: 360 });
  if (succeeded.isFailure()) throw new Error('the payment should succeed');
  return payment;
}

const providerRefund = (overrides: Record<string, unknown> = {}) => ({
  id: 're_1',
  payment: 'pay_1',
  amount: booking.amount,
  reference: booking.bookingId,
  status: 'pending',
  ...overrides,
});

const eventsOf = (payment: Payment) => payment.pullDomainEvents().map(event => event.constructor.name);

describe('A booking that lapses, and the payment it made (ADR 34)', () => {
  it('owes nothing when it lapses before its payment was made, and is marked so it cannot be paid', () => {
    const payment = due();
    payment.lapse();

    expect(payment.lapsed).toBe(true);
    expect(payment.refund).toBeNull();
    expect(eventsOf(payment)).toEqual(['PaymentDueEvent']);
  });

  it('owes the whole payment back when a payment under way succeeds for it after the lapse', () => {
    const payment = pending(due());
    payment.lapse();
    payment.receiveSucceeded({ amount: booking.amount, fee: 360 });

    expect(payment.status).toBe('paid');
    expect(payment.refund).toEqual({ amount: booking.amount, status: 'owed', providerRefundId: null, attempt: 1 });
    expect(eventsOf(payment)).toEqual([
      'PaymentDueEvent',
      'PaymentStartedEvent',
      'PaymentSucceededEvent',
      'RefundOwedEvent',
    ]);
  });

  it('owes the whole payment back when it lapses after it was paid, once', () => {
    const payment = paid(due());
    payment.lapse();
    payment.lapse();

    expect(payment.refund).toEqual({ amount: booking.amount, status: 'owed', providerRefundId: null, attempt: 1 });
    expect(eventsOf(payment).filter(name => name === 'RefundOwedEvent')).toEqual(['RefundOwedEvent']);
  });

  it('keeps its lapse and its refund through the snapshot', () => {
    const payment = paid(due());
    payment.lapse();
    const restored = Payment.fromSnapshot(payment.toSnapshot());

    expect(restored.lapsed).toBe(true);
    expect(restored.refund).toEqual({ amount: booking.amount, status: 'owed', providerRefundId: null, attempt: 1 });
    expect(restored.dueBy).toBe(booking.dueBy);
  });
});

describe('The refund of a lapsed booking, as the provider says it (ADR 34)', () => {
  const owing = () => {
    const payment = paid(due());
    payment.lapse();
    return payment;
  };

  it('is pending once the provider accepts it for the whole payment, and refunded when the provider says so', () => {
    const payment = owing();
    expect(payment.requestRefund(providerRefund()).isSuccess()).toBe(true);
    expect(payment.refund).toEqual({ amount: booking.amount, status: 'pending', providerRefundId: 're_1', attempt: 1 });
    expect(eventsOf(payment)).toContain('RefundRequestedEvent');

    expect(payment.receiveRefundSucceeded({ payment: 'pay_1', amount: booking.amount }).isSuccess()).toBe(true);
    expect(payment.refund?.status).toBe('refunded');
    expect(payment.refunded).toBe(booking.amount);
    expect(eventsOf(payment)).toContain('RefundSucceededEvent');
  });

  it('refuses an answer that is not the refund asked for, and leaves the refund owed', () => {
    const cases = [
      providerRefund({ id: '' }),
      providerRefund({ payment: 'pay_other' }),
      providerRefund({ amount: 100 }),
      providerRefund({ reference: 'booking-other' }),
      providerRefund({ status: 'succeeded' }),
    ];
    for (const answer of cases) {
      const payment = owing();
      expect(payment.requestRefund(answer).error).toBeInstanceOf(InvalidProviderRefund);
      expect(payment.refund?.status).toBe('owed');
    }
  });

  it('is owed again when the provider says the refund failed, and asked under a new key', () => {
    const payment = owing();
    const firstKey = payment.refundIdempotencyKey;
    payment.requestRefund(providerRefund());

    payment.receiveRefundFailed();
    expect(payment.refund).toEqual({ amount: booking.amount, status: 'owed', providerRefundId: null, attempt: 2 });
    expect(payment.refundIdempotencyKey).not.toBe(firstKey);
    expect(eventsOf(payment)).toContain('RefundFailedEvent');
  });

  it("is refunded on the provider's word even when it was not asked for here", () => {
    const payment = owing();

    expect(payment.receiveRefundSucceeded({ payment: 'pay_1', amount: booking.amount }).isSuccess()).toBe(true);
    expect(payment.refund?.status).toBe('refunded');
  });

  it('refuses a refund made of another amount or payment, and owes nothing for a payment that was not lapsed', () => {
    const payment = owing();
    expect(payment.receiveRefundSucceeded({ payment: 'pay_other', amount: booking.amount }).error).toBeInstanceOf(
      InvalidProviderRefund,
    );
    expect(payment.receiveRefundSucceeded({ payment: 'pay_1', amount: 100 }).error).toBeInstanceOf(
      InvalidProviderRefund,
    );
    expect(payment.refund?.status).toBe('owed');

    const plain = paid(due());
    expect(plain.receiveRefundSucceeded({ payment: 'pay_1', amount: booking.amount }).isSuccess()).toBe(true);
    expect(plain.refund).toBeNull();
  });
});

describe('The refund of a cancelled booking, as the cancellation says it (ADR 35)', () => {
  it('owes what the cancellation refunds at once when the payment was made, and never more than was paid', () => {
    const payment = paid(due());
    payment.cancel(9000);
    expect(payment.refund).toEqual({ amount: 9000, status: 'owed', providerRefundId: null, attempt: 1 });
    expect(eventsOf(payment)).toContain('RefundOwedEvent');

    const whole = paid(due());
    whole.cancel(booking.amount + 500);
    expect(whole.refund?.amount).toBe(booking.amount);
  });

  it('owes nothing when the refundable amount is zero, or the payment was never made', () => {
    const zero = paid(due());
    zero.cancel(0);
    expect(zero.refund).toBeNull();

    const unpaid = due();
    unpaid.cancel(9000);
    expect(unpaid.refund).toBeNull();
    expect(unpaid.status).toBe('due');
  });

  it('owes nothing for a payment that fails after the cancellation', () => {
    const payment = pending(due());
    payment.cancel(9000);
    payment.receiveFailed('declined');
    expect(payment.refund).toBeNull();
    expect(payment.status).toBe('due');
  });

  it('owes its refund when a payment under way succeeds after the cancellation', () => {
    const payment = pending(due());
    payment.cancel(9000);
    expect(payment.refund).toBeNull();

    expect(payment.receiveSucceeded({ amount: booking.amount, fee: 360 }).isSuccess()).toBe(true);
    expect(payment.refund).toEqual({ amount: 9000, status: 'owed', providerRefundId: null, attempt: 1 });
  });

  it('is refunded when the provider says so, and cancelling twice is nothing new', () => {
    const payment = paid(due());
    payment.cancel(9000);
    payment.cancel(1000);
    expect(payment.refund?.amount).toBe(9000);

    expect(payment.requestRefund(providerRefund({ amount: 9000 })).isSuccess()).toBe(true);
    expect(payment.receiveRefundSucceeded({ payment: 'pay_1', amount: 9000 }).isSuccess()).toBe(true);
    expect(payment.refund?.status).toBe('refunded');
    expect(payment.refunded).toBe(9000);
  });

  it('refuses a refund of another amount than the cancellation owes', () => {
    const payment = paid(due());
    payment.cancel(9000);
    expect(payment.requestRefund(providerRefund()).error).toBeInstanceOf(InvalidProviderRefund);
    expect(payment.refund?.status).toBe('owed');
  });
});
