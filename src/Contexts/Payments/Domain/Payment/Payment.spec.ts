import { PaymentStatus } from '@Contexts/Payments/Domain/Payment/PaymentStatus';
import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';
import { RefundOwedEvent } from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';

const BOOKING = 'booking-1';
const LISTING = 'listing-1';
const HOST = 'ines';
const CHECK_IN = '2026-12-01';
const TOTAL = 48_000;

function owed(): Payment {
  const due = Payment.due({
    bookingId: BOOKING,
    listingId: LISTING,
    hostId: HOST,
    checkIn: CHECK_IN,
    payerId: 'tomas',
    amount: TOTAL,
  });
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
    expect(
      Payment.due({
        bookingId: BOOKING,
        listingId: LISTING,
        hostId: HOST,
        checkIn: CHECK_IN,
        payerId: 'tomas',
        amount: 10.5,
      }).isFailure(),
    ).toBe(true);
    expect(
      Payment.due({
        bookingId: BOOKING,
        listingId: LISTING,
        hostId: HOST,
        checkIn: CHECK_IN,
        payerId: 'tomas',
        amount: -1,
      }).isFailure(),
    ).toBe(true);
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
    expect(payment.refunds).toHaveLength(0);

    expect(payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 }).isSuccess()).toBe(true);
    expect(payment.automaticRefund).toMatchObject({ kind: 'lapse', amount: TOTAL, status: 'owed' });
    expect(payment.pullDomainEvents().filter(event => event instanceof RefundOwedEvent)).toHaveLength(1);
  });

  it('owes the refund when the booking lapses after its payment was paid, once, and says so once', () => {
    const payment = paid(underWay(owed()));
    payment.pullDomainEvents();
    payment.bookingLapsed();
    payment.bookingLapsed();

    expect(payment.refunds).toHaveLength(1);
    expect(payment.automaticRefund?.amount).toBe(TOTAL);
    expect(payment.pullDomainEvents().filter(event => event instanceof RefundOwedEvent)).toHaveLength(1);
  });

  it('is asked for the refund of the whole payment, and refunded when the provider says so', () => {
    const payment = paid(underWay(owed()));
    payment.bookingLapsed();
    const refundId = payment.owedRefunds[0].id;

    expect(
      payment
        .refundRequested({ refundId, providerRefundId: 're_1', providerStatus: 'pending', amount: TOTAL - 1 })
        .isFailure(),
    ).toBe(true);
    expect(
      payment
        .refundRequested({ refundId, providerRefundId: 're_1', providerStatus: 'pending', amount: TOTAL })
        .isSuccess(),
    ).toBe(true);
    expect(payment.automaticRefund?.status).toBe('requested');

    payment.refundSucceeded({ providerRefundId: 're_other' });
    expect(payment.refunded).toBe(0);
    payment.refundSucceeded({ providerRefundId: 're_1' });
    expect(payment.automaticRefund?.status).toBe('refunded');
    expect(payment.refunded).toBe(TOTAL);
  });

  it('keeps a refund owed when the provider refuses it, and owes it again when a refund fails, counting each ask', () => {
    const payment = paid(underWay(owed()));
    payment.bookingLapsed();
    const refundId = payment.owedRefunds[0].id;

    expect(payment.refundRefused(refundId).isSuccess()).toBe(true);
    expect(payment.refundOf(refundId)?.nextAttempt()).toBe(2);
    expect(payment.refundOf(refundId)?.status).toBe('owed');

    payment.refundRequested({ refundId, providerRefundId: 're_2', providerStatus: 'pending', amount: TOTAL });
    expect(payment.refundOf(refundId)?.nextAttempt()).toBe(3);
    payment.refundFailed({ providerRefundId: 're_2' });
    expect(payment.refundOf(refundId)).toMatchObject({ status: 'owed', providerRefundId: null });
  });

  it('owes no refund for a payment that was never paid, and refuses to request one that is not owed', () => {
    const payment = underWay(owed());
    payment.bookingLapsed();
    expect(payment.refunds).toHaveLength(0);
    expect(payment.refundRefused('none').isFailure()).toBe(true);
    expect(
      payment
        .refundRequested({ refundId: 'none', providerRefundId: 're_1', providerStatus: 'pending', amount: TOTAL })
        .isFailure(),
    ).toBe(true);
  });
});

function paid(payment: Payment): Payment {
  const succeeded = payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });
  if (succeeded.isFailure()) throw succeeded.error;
  return payment;
}

describe("A cancelled booking's refund (ADR 35)", () => {
  it('owes what the cancellation says is refundable, once a paid payment is cancelled, and records the owing', () => {
    const payment = paid(underWay(owed()));
    payment.pullDomainEvents();
    expect(payment.bookingCancelled({ refundable: 20_000 }).isSuccess()).toBe(true);

    expect(payment.automaticRefund).toMatchObject({
      kind: 'cancellation',
      amount: 20_000,
      reason: 'Booking cancelled',
    });
    expect(payment.pullDomainEvents().filter(event => event instanceof RefundOwedEvent)).toHaveLength(1);
  });

  it('owes nothing when the cancellation says nothing is refundable: nothing is owed, asked or recorded', () => {
    const payment = paid(underWay(owed()));
    payment.pullDomainEvents();
    payment.bookingCancelled({ refundable: 0 });
    expect(payment.refunds).toHaveLength(0);
    expect(payment.pullDomainEvents().filter(event => event instanceof RefundOwedEvent)).toHaveLength(0);
  });

  it('owes the refund once the payment is paid, when the booking was cancelled while the payment was still under way', () => {
    const payment = underWay(owed());
    payment.bookingCancelled({ refundable: 12_000 });
    expect(payment.refunds).toHaveLength(0);

    paid(payment);
    expect(payment.automaticRefund).toMatchObject({ kind: 'cancellation', amount: 12_000 });
  });

  it('is never more than what was paid', () => {
    const payment = paid(underWay(owed()));
    payment.bookingCancelled({ refundable: TOTAL + 5_000 });
    expect(payment.automaticRefund?.amount).toBe(TOTAL);
  });

  it('is refunded by its amount when the provider accepts and succeeds, and the provider id is the one asked for', () => {
    const payment = paid(underWay(owed()));
    payment.bookingCancelled({ refundable: 20_000 });
    const refundId = payment.automaticRefund!.id;

    expect(
      payment
        .refundRequested({ refundId, providerRefundId: 're_1', providerStatus: 'pending', amount: 20_000 })
        .isSuccess(),
    ).toBe(true);
    expect(payment.automaticRefund).toMatchObject({ status: 'requested', providerRefundId: 're_1' });
    payment.refundSucceeded({ providerRefundId: 're_1' });
    expect(payment.refunded).toBe(20_000);
  });

  it('is refused for an amount other than the one owed, and a refund that fails is owed again', () => {
    const payment = paid(underWay(owed()));
    payment.bookingCancelled({ refundable: 20_000 });
    const refundId = payment.automaticRefund!.id;

    expect(
      payment
        .refundRequested({ refundId, providerRefundId: 're_1', providerStatus: 'pending', amount: TOTAL })
        .isFailure(),
    ).toBe(true);
    payment.refundRequested({ refundId, providerRefundId: 're_1', providerStatus: 'pending', amount: 20_000 });
    payment.refundFailed({ providerRefundId: 're_1' });
    expect(payment.automaticRefund?.status).toBe('owed');
  });

  it('is kept once: a second cancellation changes nothing', () => {
    const payment = paid(underWay(owed()));
    payment.bookingCancelled({ refundable: 20_000 });
    payment.bookingCancelled({ refundable: 40_000 });
    expect(payment.refunds).toHaveLength(1);
    expect(payment.automaticRefund?.amount).toBe(20_000);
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

describe("A host's refund of a paid booking (ADR 36)", () => {
  it('is owed to the refunder with its reason, and recorded, and is the one the payment holds', () => {
    const payment = paid(underWay(owed()));
    payment.pullDomainEvents();

    const refunded = payment.refundByHost({ by: 'ines', amount: 5_000, reason: '  Broken shower  ' });
    expect(refunded.isSuccess()).toBe(true);
    expect(payment.refunds).toHaveLength(1);
    expect(payment.refunds[0]).toMatchObject({
      id: refunded.data,
      kind: 'host',
      amount: 5_000,
      reason: 'Broken shower',
      by: 'ines',
      status: 'owed',
    });
    expect(Number.isNaN(Date.parse(payment.refunds[0].at))).toBe(false);
    expect(payment.pullDomainEvents().filter(event => event instanceof RefundOwedEvent)).toHaveLength(1);
  });

  it('is refused for a booking that is not paid', () => {
    expect(owed().refundByHost({ by: 'ines', amount: 1, reason: 'Late' }).isFailure()).toBe(true);
  });

  it('is refused for an amount under one cent or not a whole number of cents, and for a reason of no or more than 200 characters', () => {
    const payment = paid(underWay(owed()));
    expect(payment.refundByHost({ by: 'ines', amount: 0, reason: 'Late' }).isFailure()).toBe(true);
    expect(payment.refundByHost({ by: 'ines', amount: 1.5, reason: 'Late' }).isFailure()).toBe(true);
    expect(payment.refundByHost({ by: 'ines', amount: -5, reason: 'Late' }).isFailure()).toBe(true);
    expect(payment.refundByHost({ by: 'ines', amount: 100, reason: '   ' }).isFailure()).toBe(true);
    expect(payment.refundByHost({ by: 'ines', amount: 100, reason: 'x'.repeat(201) }).isFailure()).toBe(true);
    expect(payment.refunds).toHaveLength(0);
    expect(payment.refundByHost({ by: 'ines', amount: 1, reason: 'x'.repeat(200) }).isSuccess()).toBe(true);
  });

  it('is never more than what was paid, counting the cancellation refund and every other refund together', () => {
    const payment = paid(underWay(owed()));
    expect(payment.refundByHost({ by: 'ines', amount: 30_000, reason: 'Storm' }).isSuccess()).toBe(true);
    expect(payment.refundByHost({ by: 'ines', amount: 18_001, reason: 'Storm' }).isFailure()).toBe(true);
    expect(payment.refundByHost({ by: 'ines', amount: 18_000, reason: 'Storm' }).isSuccess()).toBe(true);
    expect(payment.refundByHost({ by: 'ines', amount: 1, reason: 'Storm' }).isFailure()).toBe(true);
    expect(payment.refunds.reduce((sum, refund) => sum + refund.amount, 0)).toBe(TOTAL);
  });

  it('takes what is left of the payment for a cancellation that is owed after the host refunded part of it', () => {
    const payment = paid(underWay(owed()));
    payment.refundByHost({ by: 'ines', amount: 30_000, reason: 'Storm' });
    payment.bookingCancelled({ refundable: 20_000 });
    expect(payment.automaticRefund).toMatchObject({ kind: 'cancellation', amount: 18_000 });
  });

  it('is asked, pending and refunded per refund, each with its own provider id', () => {
    const payment = paid(underWay(owed()));
    const first = payment.refundByHost({ by: 'ines', amount: 5_000, reason: 'Shower' }).data as string;
    const second = payment.refundByHost({ by: 'ines', amount: 7_000, reason: 'Storm' }).data as string;

    payment.refundRequested({ refundId: first, providerRefundId: 're_a', providerStatus: 'pending', amount: 5_000 });
    payment.refundRequested({ refundId: second, providerRefundId: 're_b', providerStatus: 'pending', amount: 7_000 });
    payment.refundSucceeded({ providerRefundId: 're_b' });

    expect(payment.refunds.map(refund => refund.status)).toEqual(['requested', 'refunded']);
    expect(payment.refunded).toBe(7_000);
    expect(payment.owedRefunds).toHaveLength(0);
  });

  it('is rebuilt from storage with its refunds in the order they were made', () => {
    const payment = paid(underWay(owed()));
    payment.refundByHost({ by: 'ines', amount: 5_000, reason: 'Shower' });
    payment.refundByHost({ by: 'ines', amount: 7_000, reason: 'Storm' });

    const rebuilt = Payment.fromSnapshot(payment.toSnapshot());
    expect(rebuilt.refunds.map(refund => refund.reason)).toEqual(['Shower', 'Storm']);
    expect(rebuilt.pullDomainEvents()).toHaveLength(0);
  });
});

describe('A payment declared paid directly by its host (feature 36)', () => {
  it('reads declared, is never verified, and records that it was declared', () => {
    const payment = owed();
    payment.pullDomainEvents();

    expect(payment.declareDirectly({ by: HOST }).isFailure()).toBe(false);

    expect(payment.status).toBe(PaymentStatus.DECLARED);
    expect(payment.pullDomainEvents()).toEqual([expect.objectContaining({ name: 'PaymentDeclaredEvent' })]);
  });

  it('is declared once: a second declaration is no change', () => {
    const payment = owed();
    payment.declareDirectly({ by: HOST });
    payment.pullDomainEvents();

    expect(payment.declareDirectly({ by: HOST }).isFailure()).toBe(false);
    expect(payment.pullDomainEvents()).toHaveLength(0);
  });

  it('refuses a payment that is not due: paid, under way, lapsed or cancelled', () => {
    const under = underWay(owed());
    expect(under.declareDirectly({ by: HOST }).isFailure()).toBe(true);

    const lapsed = owed();
    lapsed.bookingLapsed();
    expect(lapsed.declareDirectly({ by: HOST }).isFailure()).toBe(true);

    const cancelled = owed();
    cancelled.bookingCancelled({ refundable: 0 });
    expect(cancelled.declareDirectly({ by: HOST }).isFailure()).toBe(true);

    const paid = underWay(owed());
    paid.providerSucceeded({ providerPaymentId: 'pay_1', fee: 0 });
    expect(paid.declareDirectly({ by: HOST }).isFailure()).toBe(true);
    expect(paid.status).toBe(PaymentStatus.PAID);
  });

  it('is never paid by the provider: a word about its payment is no change, and it owes no refund when cancelled', () => {
    const payment = owed();
    payment.declareDirectly({ by: HOST });
    payment.pullDomainEvents();

    expect(
      payment
        .start({ providerPaymentId: 'pay_1', payUrl: 'u', providerStatus: 'requires_payment', amount: TOTAL })
        .isFailure(),
    ).toBe(true);
    payment.bookingCancelled({ refundable: TOTAL });

    expect(payment.status).toBe(PaymentStatus.DECLARED);
    expect(payment.refunds).toHaveLength(0);
    expect(payment.pullDomainEvents()).toHaveLength(0);
  });

  it('round-trips through storage with its declared status', () => {
    const payment = owed();
    payment.declareDirectly({ by: HOST });

    const rebuilt = Payment.fromSnapshot(payment.toSnapshot());
    expect(rebuilt.status).toBe(PaymentStatus.DECLARED);
  });
});

describe('Payment disputes (feature 39)', () => {
  function paid(): Payment {
    const payment = underWay(owed());
    const succeeded = payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 1_000 });
    if (succeeded.isFailure()) throw succeeded.error;
    return payment;
  }

  it('reads disputed while a dispute the provider opened is open, and holds the payout', () => {
    const payment = paid();
    payment.pullDomainEvents();

    payment.disputeOpened({ providerDisputeId: 'dp_1', providerPaymentId: 'pay_1', amount: 48_000 });

    expect(payment.disputed).toBe(true);
    expect(payment.payoutHeldByDispute).toBe(true);
    expect(payment.dispute).toBeNull();
    expect(payment.pullDomainEvents()).toEqual([expect.objectContaining({ name: 'DisputeOpenedEvent' })]);
  });

  it('is no longer disputed once it is won, and the payout goes ahead', () => {
    const payment = paid();
    payment.disputeOpened({ providerDisputeId: 'dp_1', providerPaymentId: 'pay_1', amount: 48_000 });

    payment.disputeClosed({ providerDisputeId: 'dp_1', providerPaymentId: 'pay_1', amount: 48_000, outcome: 'won' });

    expect(payment.disputed).toBe(false);
    expect(payment.dispute).toEqual({ outcome: 'won' });
    expect(payment.payoutHeldByDispute).toBe(false);
  });

  it('holds the payout for good once it is lost, and says so', () => {
    const payment = paid();
    payment.disputeOpened({ providerDisputeId: 'dp_1', providerPaymentId: 'pay_1', amount: 20_000 });
    payment.pullDomainEvents();

    payment.disputeClosed({ providerDisputeId: 'dp_1', providerPaymentId: 'pay_1', amount: 20_000, outcome: 'lost' });

    expect(payment.disputed).toBe(false);
    expect(payment.dispute).toEqual({ outcome: 'lost' });
    expect(payment.payoutHeldByDispute).toBe(true);
    expect(payment.disputeOf('dp_1')).toEqual({ providerDisputeId: 'dp_1', amount: 20_000, outcome: 'lost' });
    expect(payment.pullDomainEvents()).toEqual([expect.objectContaining({ name: 'DisputeClosedEvent' })]);
  });

  it('opens a dispute whose opening word was not heard yet, so that its close is kept', () => {
    const payment = paid();

    payment.disputeClosed({ providerDisputeId: 'dp_2', providerPaymentId: 'pay_1', amount: 5_000, outcome: 'lost' });

    expect(payment.dispute).toEqual({ outcome: 'lost' });
    expect(payment.disputeOf('dp_2')?.amount).toBe(5_000);
  });

  it('is no change for a dispute already closed, a word about another payment, or a payment not paid', () => {
    const payment = paid();
    payment.disputeOpened({ providerDisputeId: 'dp_1', providerPaymentId: 'pay_1', amount: 48_000 });
    payment.disputeClosed({ providerDisputeId: 'dp_1', providerPaymentId: 'pay_1', amount: 48_000, outcome: 'won' });
    payment.disputeClosed({ providerDisputeId: 'dp_1', providerPaymentId: 'pay_1', amount: 48_000, outcome: 'lost' });
    payment.disputeOpened({ providerDisputeId: 'dp_3', providerPaymentId: 'pay_other', amount: 1_000 });

    expect(payment.dispute).toEqual({ outcome: 'won' });
    expect(payment.disputeOf('dp_3')).toBeNull();

    const due = owed();
    due.disputeOpened({ providerDisputeId: 'dp_4', providerPaymentId: 'pay_1', amount: 1_000 });
    expect(due.disputed).toBe(false);
  });

  it('refuses a dispute for an amount that is not whole cents, or more than was paid, or an outcome that is neither won nor lost', () => {
    const payment = paid();

    expect(
      payment.disputeOpened({ providerDisputeId: 'dp_1', providerPaymentId: 'pay_1', amount: 10.5 }).isFailure(),
    ).toBe(true);
    expect(
      payment.disputeOpened({ providerDisputeId: 'dp_1', providerPaymentId: 'pay_1', amount: 48_001 }).isFailure(),
    ).toBe(true);
    payment.disputeOpened({ providerDisputeId: 'dp_1', providerPaymentId: 'pay_1', amount: 48_000 });
    expect(
      payment
        .disputeClosed({ providerDisputeId: 'dp_1', providerPaymentId: 'pay_1', amount: 48_000, outcome: 'maybe' })
        .isFailure(),
    ).toBe(true);
    expect(payment.disputed).toBe(true);
  });

  it('keeps its disputes when rebuilt from storage, and refuses a dispute outcome it does not know', () => {
    const payment = paid();
    payment.disputeOpened({ providerDisputeId: 'dp_1', providerPaymentId: 'pay_1', amount: 48_000 });
    payment.disputeClosed({ providerDisputeId: 'dp_1', providerPaymentId: 'pay_1', amount: 48_000, outcome: 'lost' });

    const rebuilt = Payment.fromSnapshot({ ...payment.toSnapshot(), version: 3 });
    expect(rebuilt.dispute).toEqual({ outcome: 'lost' });
    expect(rebuilt.payoutHeldByDispute).toBe(true);

    const snapshot = payment.toSnapshot();
    expect(() =>
      Payment.fromSnapshot({
        ...snapshot,
        disputes: [{ providerDisputeId: 'dp_1', amount: 1, outcome: 'maybe' as never }],
      }),
    ).toThrow();
  });
});
