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

  it('waits for the traveller at the action url the provider gave, and says so once, until the provider decides', () => {
    const payment = underWay(owed());
    payment.pullDomainEvents();

    const waiting = payment.requiresAction({ providerPaymentId: 'pay_1', actionUrl: 'https://bank.test/act/pay_1' });
    expect(waiting.isSuccess()).toBe(true);
    expect(payment.status).toBe(PaymentStatus.REQUIRES_ACTION);
    expect(payment.underWay()).toEqual({
      paymentId: 'pay_1',
      payUrl: 'https://provider.test/pay/pay_1',
      actionUrl: 'https://bank.test/act/pay_1',
    });
    expect(payment.pullDomainEvents()).toEqual([expect.objectContaining({ name: 'PaymentRequiresActionEvent' })]);

    // The same word again changes nothing and records nothing.
    expect(
      payment.requiresAction({ providerPaymentId: 'pay_1', actionUrl: 'https://bank.test/act/pay_1' }).isSuccess(),
    ).toBe(true);
    expect(payment.pullDomainEvents()).toEqual([]);
  });

  it('refuses an action url that is empty, and ignores action for a payment it did not give or not under way', () => {
    const payment = underWay(owed());
    expect(payment.requiresAction({ providerPaymentId: 'pay_1', actionUrl: ' ' }).isFailure()).toBe(true);
    expect(payment.status).toBe(PaymentStatus.PENDING);

    expect(payment.requiresAction({ providerPaymentId: 'pay_9', actionUrl: 'https://bank.test/act' }).isSuccess()).toBe(
      true,
    );
    expect(payment.status).toBe(PaymentStatus.PENDING);

    expect(owed().requiresAction({ providerPaymentId: 'pay_1', actionUrl: 'https://bank.test/act' }).isSuccess()).toBe(
      true,
    );
  });

  it('is paid, or due again, from waiting for the traveller as from pending', () => {
    const paid = underWay(owed());
    paid.requiresAction({ providerPaymentId: 'pay_1', actionUrl: 'https://bank.test/act/pay_1' });
    expect(paid.providerSucceeded({ providerPaymentId: 'pay_1', fee: 480 }).isSuccess()).toBe(true);
    expect(paid.status).toBe(PaymentStatus.PAID);
    expect(paid.fee).toBe(480);
    expect(paid.underWay()).toBeNull();

    const failed = underWay(owed());
    failed.requiresAction({ providerPaymentId: 'pay_1', actionUrl: 'https://bank.test/act/pay_1' });
    expect(failed.providerFailed({ providerPaymentId: 'pay_1', reason: 'declined' }).isSuccess()).toBe(true);
    expect(failed.status).toBe(PaymentStatus.DUE);
    expect(failed.underWay()).toBeNull();
    expect(failed.toSnapshot().actionUrl).toBeNull();
  });

  it('keeps its action url when rebuilt from storage', () => {
    const payment = underWay(owed());
    payment.requiresAction({ providerPaymentId: 'pay_1', actionUrl: 'https://bank.test/act/pay_1' });
    const rebuilt = Payment.fromSnapshot(payment.toSnapshot());

    expect(rebuilt.status).toBe(PaymentStatus.REQUIRES_ACTION);
    expect(rebuilt.underWay()?.actionUrl).toBe('https://bank.test/act/pay_1');
  });

  it('is rebuilt from storage without recording anything', () => {
    const payment = underWay(owed());
    const restored = Payment.fromSnapshot({ ...payment.toSnapshot(), version: 1 });

    expect(restored.status).toBe(PaymentStatus.PENDING);
    expect(restored.underWay()).toEqual({ paymentId: 'pay_1', payUrl: 'https://provider.test/pay/pay_1' });
    expect(restored.pullDomainEvents()).toEqual([]);
  });
});

const REFUND_OWED = 'RefundOwedEvent';

function namesOf(payment: Payment): string[] {
  return payment.pullDomainEvents().map(event => event.name);
}

describe('Payment and a lapsed booking (ADR 34)', () => {
  it('takes no payment once its booking lapsed: the provider is not asked for one, and the payment is not opened', () => {
    const payment = owed();
    payment.bookingLapsed();

    expect(payment.lapsed).toBe(true);
    expect(
      payment
        .start({
          providerPaymentId: 'pay_1',
          payUrl: 'https://provider.test/pay/pay_1',
          providerStatus: 'requires_payment',
          amount: TOTAL,
        })
        .isFailure(),
    ).toBe(true);
    expect(payment.status).toBe(PaymentStatus.DUE);
  });

  it('owes nothing when the booking lapsed unpaid, and a payment that succeeds afterwards is refunded in full', () => {
    const payment = underWay(owed());
    payment.pullDomainEvents();
    payment.bookingLapsed();
    expect(payment.refundOwed).toBe(false);

    payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });

    expect(payment.status).toBe(PaymentStatus.PAID);
    expect(payment.refundStatus).toBe('owed');
    expect(namesOf(payment)).toEqual(['PaymentSucceededEvent', REFUND_OWED]);
  });

  it('owes the refund when the booking lapses after its payment was paid, once, and says so once', () => {
    const payment = underWay(owed());
    payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });
    payment.pullDomainEvents();

    payment.bookingLapsed();
    payment.bookingLapsed();

    expect(payment.refundOwed).toBe(true);
    expect(payment.pullDomainEvents()).toEqual([
      expect.objectContaining({
        name: REFUND_OWED,
        payload: { bookingId: BOOKING, paymentId: 'pay_1', amount: TOTAL },
      }),
    ]);
  });

  it('is asked for the refund of the whole payment, and refunded when the provider says so', () => {
    const payment = underWay(owed());
    payment.bookingLapsed();
    payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });

    expect(payment.nextRefundAttempt()).toBe(1);
    expect(
      payment.refundRequested({ refundId: 're_1', providerStatus: 'pending', amount: TOTAL - 1 }).isFailure(),
    ).toBe(true);
    expect(payment.refundRequested({ refundId: 're_1', providerStatus: 'pending', amount: TOTAL }).isSuccess()).toBe(
      true,
    );
    expect(payment.refundStatus).toBe('requested');
    expect(payment.refundOwed).toBe(false);

    payment.refundSucceeded({ refundId: 're_other' });
    expect(payment.refundStatus).toBe('requested');
    payment.refundSucceeded({ refundId: 're_1' });
    expect(payment.refundStatus).toBe('refunded');
  });

  it('keeps a refund owed when the provider refuses it, and owes it again when a refund fails, each ask under its own key', () => {
    const payment = underWay(owed());
    payment.bookingLapsed();
    payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });

    expect(payment.refundRefused().isSuccess()).toBe(true);
    expect(payment.refundOwed).toBe(true);
    expect(payment.nextRefundAttempt()).toBe(2);

    payment.refundRequested({ refundId: 're_2', providerStatus: 'pending', amount: TOTAL });
    payment.refundFailed({ refundId: 're_2' });
    expect(payment.refundOwed).toBe(true);
    expect(payment.refundId).toBeNull();
    expect(payment.nextRefundAttempt()).toBe(3);
  });

  it('owes no refund for a payment that was never paid, and refuses to request one that is not owed', () => {
    const payment = underWay(owed());
    payment.bookingLapsed();

    expect(payment.refundOwed).toBe(false);
    expect(payment.refundRefused().isFailure()).toBe(true);
    expect(payment.refundRequested({ refundId: 're_1', providerStatus: 'pending', amount: TOTAL }).isFailure()).toBe(
      true,
    );
  });
});

function paid(payment: Payment): Payment {
  const succeeded = payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });
  if (succeeded.isFailure()) throw succeeded.error;
  return payment;
}

function requested(payment: Payment, refundId: string, amount: number): Payment {
  const asked = payment.refundRequested({ refundId, providerStatus: 'pending', amount });
  if (asked.isFailure()) throw asked.error;
  return payment;
}

describe("A cancelled booking's refund (ADR 35)", () => {
  it('owes what the cancellation says is refundable, once a paid payment is cancelled, and records the owing', () => {
    const payment = paid(underWay(owed()));
    payment.pullDomainEvents();

    expect(payment.bookingCancelled({ refundable: 20_000 }).isSuccess()).toBe(true);

    expect(payment.refundStatus).toBe('owed');
    expect(payment.refundAmount).toBe(20_000);
    expect(payment.pullDomainEvents()).toEqual([
      expect.objectContaining({ name: 'RefundOwedEvent', payload: expect.objectContaining({ amount: 20_000 }) }),
    ]);
  });

  it('owes nothing when the cancellation says nothing is refundable: nothing is owed, asked or recorded', () => {
    const payment = paid(underWay(owed()));
    payment.pullDomainEvents();

    payment.bookingCancelled({ refundable: 0 });

    expect(payment.refundStatus).toBe('none');
    expect(payment.refundOwed).toBe(false);
    expect(payment.pullDomainEvents()).toEqual([]);
  });

  it('owes the refund once the payment is paid, when the booking was cancelled while the payment was still under way', () => {
    const payment = underWay(owed());
    payment.bookingCancelled({ refundable: 12_000 });
    expect(payment.refundStatus).toBe('none');

    paid(payment);

    expect(payment.refundStatus).toBe('owed');
    expect(payment.refundAmount).toBe(12_000);
  });

  it('is never more than what was paid', () => {
    const payment = paid(underWay(owed()));

    payment.bookingCancelled({ refundable: TOTAL + 5_000 });

    expect(payment.refundAmount).toBe(TOTAL);
  });

  it('is refunded by its amount when the provider accepts and succeeds, and the provider id is the one asked for', () => {
    const payment = paid(underWay(owed()));
    payment.bookingCancelled({ refundable: 20_000 });
    payment.pullDomainEvents();

    requested(payment, 're_1', 20_000);
    expect(payment.refundStatus).toBe('requested');
    expect(payment.pullDomainEvents()).toEqual([
      expect.objectContaining({ name: 'RefundRequestedEvent', payload: expect.objectContaining({ amount: 20_000 }) }),
    ]);

    payment.refundSucceeded({ refundId: 're_1' });
    expect(payment.refundStatus).toBe('refunded');
    expect(payment.refunded).toBe(20_000);
    expect(payment.pullDomainEvents()).toEqual([
      expect.objectContaining({ name: 'RefundSucceededEvent', payload: expect.objectContaining({ amount: 20_000 }) }),
    ]);
  });

  it('is refused for an amount other than the one owed, and a refund that fails is owed again and recorded as failed', () => {
    const payment = paid(underWay(owed()));
    payment.bookingCancelled({ refundable: 20_000 });

    expect(payment.refundRequested({ refundId: 're_1', providerStatus: 'pending', amount: TOTAL }).isFailure()).toBe(
      true,
    );

    requested(payment, 're_1', 20_000);
    payment.pullDomainEvents();
    payment.refundFailed({ refundId: 're_1' });

    expect(payment.refundStatus).toBe('owed');
    expect(payment.refunded).toBe(0);
    expect(payment.pullDomainEvents()).toEqual([expect.objectContaining({ name: 'RefundFailedEvent' })]);
  });

  it('is kept once: a second cancellation changes nothing', () => {
    const payment = paid(underWay(owed()));
    payment.bookingCancelled({ refundable: 20_000 });
    payment.pullDomainEvents();

    payment.bookingCancelled({ refundable: 40_000 });

    expect(payment.refundAmount).toBe(20_000);
    expect(payment.pullDomainEvents()).toEqual([]);
  });

  it('takes no payment: a cancelled booking refuses one before the provider is asked', () => {
    const payment = owed();
    payment.bookingCancelled({ refundable: 0 });

    const started = payment.start({
      providerPaymentId: 'pay_1',
      payUrl: 'https://provider.test/pay/pay_1',
      providerStatus: 'requires_payment',
      amount: TOTAL,
    });

    expect(started.isFailure()).toBe(true);
    expect(payment.status).toBe(PaymentStatus.DUE);
  });
});
