import { Payment, PaymentRefund } from './Payment';
import {
  InvalidProviderRefund,
  InvalidRefundAmount,
  InvalidRefundReason,
  PaymentNotDue,
  PaymentNotPaid,
  RefundAfterPayout,
  RefundExceedsPaid,
} from './PaymentExceptions';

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
  const succeeded = payment.receiveSucceeded({ amount: booking.amount, fee: 360 }, new Date());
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

/** The refund the aggregate owes first: the cancellation's or a lapse's, or the one given first. */
function first(payment: Payment): PaymentRefund {
  const refund = payment.refunds[0];
  if (!refund) throw new Error('a refund should be owed');
  return refund;
}

const eventsOf = (payment: Payment) => payment.pullDomainEvents().map(event => event.constructor.name);

describe('A booking that lapses, and the payment it made (ADR 34)', () => {
  it('owes nothing when it lapses before its payment was made, and is marked so it cannot be paid', () => {
    const payment = due();
    payment.lapse(new Date());

    expect(payment.lapsed).toBe(true);
    expect(payment.refunds).toEqual([]);
    expect(eventsOf(payment)).toEqual(['PaymentDueEvent']);
  });

  it('owes the whole payment back when a payment under way succeeds for it after the lapse', () => {
    const payment = pending(due());
    payment.lapse(new Date());
    payment.receiveSucceeded({ amount: booking.amount, fee: 360 }, new Date());

    expect(payment.status).toBe('paid');
    expect(payment.refunds).toEqual([
      expect.objectContaining({ amount: booking.amount, status: 'owed', by: null, providerRefundId: null, attempt: 1 }),
    ]);
    expect(eventsOf(payment)).toEqual([
      'PaymentDueEvent',
      'PaymentStartedEvent',
      'PaymentSucceededEvent',
      'RefundOwedEvent',
    ]);
  });

  it('owes the whole payment back when it lapses after it was paid, once', () => {
    const payment = paid(due());
    payment.lapse(new Date());
    payment.lapse(new Date());

    expect(payment.refunds).toEqual([expect.objectContaining({ amount: booking.amount, status: 'owed', by: null })]);
    expect(eventsOf(payment).filter(name => name === 'RefundOwedEvent')).toEqual(['RefundOwedEvent']);
  });

  it('keeps its lapse, its refund and its listing through the snapshot', () => {
    const payment = paid(due());
    payment.lapse(new Date());
    const restored = Payment.fromSnapshot(payment.toSnapshot());

    expect(restored.lapsed).toBe(true);
    expect(restored.refunds).toEqual(payment.refunds);
    expect(restored.dueBy).toBe(booking.dueBy);
    expect(restored.listingId).toBe('listing-1');
  });
});

describe('The refund of a lapsed booking, as the provider says it (ADR 34)', () => {
  const owing = () => {
    const payment = paid(due());
    payment.lapse(new Date());
    return payment;
  };

  it('is pending once the provider accepts it for the whole payment, and refunded when the provider says so', () => {
    const payment = owing();
    const id = first(payment).id;
    expect(payment.requestRefund(id, providerRefund()).isSuccess()).toBe(true);
    expect(first(payment)).toEqual(
      expect.objectContaining({ amount: booking.amount, status: 'pending', providerRefundId: 're_1', attempt: 1 }),
    );
    expect(eventsOf(payment)).toContain('RefundRequestedEvent');

    expect(payment.receiveRefundSucceeded({ id: 're_1', payment: 'pay_1', amount: booking.amount }).isSuccess()).toBe(
      true,
    );
    expect(first(payment).status).toBe('refunded');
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
      expect(payment.requestRefund(first(payment).id, answer).error).toBeInstanceOf(InvalidProviderRefund);
      expect(first(payment).status).toBe('owed');
    }
  });

  it('is owed again when the provider says the refund failed, and asked under a new key', () => {
    const payment = owing();
    const firstKey = payment.refundIdempotencyKey(first(payment));
    payment.requestRefund(first(payment).id, providerRefund());

    payment.receiveRefundFailed({ id: 're_1', amount: booking.amount });
    expect(first(payment)).toEqual(
      expect.objectContaining({ amount: booking.amount, status: 'owed', providerRefundId: null, attempt: 2 }),
    );
    expect(payment.refundIdempotencyKey(first(payment))).not.toBe(firstKey);
    expect(eventsOf(payment)).toContain('RefundFailedEvent');
  });

  it("is refunded on the provider's word even when it was not asked for here", () => {
    const payment = owing();

    expect(payment.receiveRefundSucceeded({ payment: 'pay_1', amount: booking.amount }).isSuccess()).toBe(true);
    expect(first(payment).status).toBe('refunded');
  });

  it('refuses a refund made of another amount or payment, and owes nothing for a payment that was not lapsed', () => {
    const payment = owing();
    expect(
      payment.receiveRefundSucceeded({ id: 're_1', payment: 'pay_other', amount: booking.amount }).error,
    ).toBeInstanceOf(InvalidProviderRefund);
    expect(payment.receiveRefundSucceeded({ id: 're_1', payment: 'pay_1', amount: 100 }).error).toBeInstanceOf(
      InvalidProviderRefund,
    );
    expect(first(payment).status).toBe('owed');

    const plain = paid(due());
    expect(plain.receiveRefundSucceeded({ payment: 'pay_1', amount: booking.amount }).isSuccess()).toBe(true);
    expect(plain.refunds).toEqual([]);
  });
});

describe('The refund of a cancelled booking, as the cancellation says it (ADR 35)', () => {
  it('owes what the cancellation refunds at once when the payment was made, and never more than was paid', () => {
    const payment = paid(due());
    payment.cancel(9000, new Date());
    expect(payment.refunds).toEqual([expect.objectContaining({ amount: 9000, status: 'owed', by: null })]);
    expect(eventsOf(payment)).toContain('RefundOwedEvent');

    const whole = paid(due());
    whole.cancel(booking.amount + 500, new Date());
    expect(whole.refunds[0]?.amount).toBe(booking.amount);
  });

  it('owes nothing when the refundable amount is zero, or the payment was never made', () => {
    const zero = paid(due());
    zero.cancel(0, new Date());
    expect(zero.refunds).toEqual([]);

    const unpaid = due();
    unpaid.cancel(9000, new Date());
    expect(unpaid.refunds).toEqual([]);
    expect(unpaid.status).toBe('due');
  });

  it('is no longer paid once cancelled unpaid, through the provider, by a declaration or a transfer: it owes nothing', () => {
    const answer = {
      id: 'pay_1',
      amount: booking.amount,
      reference: booking.bookingId,
      status: 'requires_payment',
      payUrl: 'https://provider.test/pay/pay_1',
    };
    const unpaid = due();
    unpaid.cancel(0, new Date());
    expect(unpaid.start(answer).error).toBeInstanceOf(PaymentNotDue);
    expect(unpaid.declarePaid().error).toBeInstanceOf(PaymentNotDue);
    expect(unpaid.status).toBe('due');

    // A proof of transfer sent before the cancellation is not confirmed after it.
    const transferred = due();
    const sent = transferred.sendTransferProof(
      booking.travellerId,
      { name: 'proof.pdf', bytes: new TextEncoder().encode('%PDF-1.4 a proof') },
      new Date('2026-12-20T10:00:00.000Z'),
    );
    expect(sent.isSuccess()).toBe(true);
    transferred.cancel(9000, new Date());
    expect(transferred.confirmTransfer(new Date('2026-12-21T10:00:00.000Z')).error).toBeInstanceOf(PaymentNotDue);
    expect(transferred.status).toBe('due');

    // A payment under way that fails after the cancellation is not started again.
    const failed = pending(due());
    failed.cancel(9000, new Date());
    failed.receiveFailed('declined');
    expect(failed.start({ ...answer, id: 'pay_2' }).error).toBeInstanceOf(PaymentNotDue);
  });

  it('owes nothing for a payment that fails after the cancellation', () => {
    const payment = pending(due());
    payment.cancel(9000, new Date());
    payment.receiveFailed('declined');
    expect(payment.refunds).toEqual([]);
    expect(payment.status).toBe('due');
  });

  it('owes its refund when a payment under way succeeds after the cancellation', () => {
    const payment = pending(due());
    payment.cancel(9000, new Date());
    expect(payment.refunds).toEqual([]);

    expect(payment.receiveSucceeded({ amount: booking.amount, fee: 360 }, new Date()).isSuccess()).toBe(true);
    expect(payment.refunds).toEqual([expect.objectContaining({ amount: 9000, status: 'owed', by: null })]);
  });

  it('is refunded when the provider says so, and cancelling twice is nothing new', () => {
    const payment = paid(due());
    payment.cancel(9000, new Date());
    payment.cancel(1000, new Date());
    expect(payment.refunds).toHaveLength(1);

    expect(payment.requestRefund(first(payment).id, providerRefund({ amount: 9000 })).isSuccess()).toBe(true);
    expect(payment.receiveRefundSucceeded({ id: 're_1', payment: 'pay_1', amount: 9000 }).isSuccess()).toBe(true);
    expect(first(payment).status).toBe('refunded');
    expect(payment.refunded).toBe(9000);
  });

  it('refuses a refund of another amount than the cancellation owes', () => {
    const payment = paid(due());
    payment.cancel(9000, new Date());
    expect(payment.requestRefund(first(payment).id, providerRefund()).error).toBeInstanceOf(InvalidProviderRefund);
    expect(first(payment).status).toBe('owed');
  });
});

describe('A host refunds part of a paid booking (ADR 36)', () => {
  const refundFor = (payment: Payment, amount: number, reason = 'A broken shower') =>
    payment.refundByHost({ amount, reason, by: 'host-1', payoutOpened: false }, new Date('2027-02-01T10:00:00.000Z'));

  it('is refused once the booking was paid out to the host, who keeps nothing of it from the platform (ADR 140)', () => {
    const payment = paid(due());
    const refused = payment.refundByHost(
      { amount: 1000, reason: 'A broken lamp', by: 'host-1', payoutOpened: true },
      new Date(),
    );
    expect(refused.error).toBeInstanceOf(RefundAfterPayout);
    expect(payment.refunds).toEqual([]);
  });

  it('owes a refund of any amount of at least 1 cent, by the account, with its reason, oldest first', () => {
    const payment = paid(due());
    const made = refundFor(payment, 2500);

    expect(made.isSuccess()).toBe(true);
    expect(payment.refunds).toEqual([
      {
        id: made.isSuccess() ? made.data.id : '',
        amount: 2500,
        reason: 'A broken shower',
        by: 'host-1',
        claimId: null,
        status: 'owed',
        providerRefundId: null,
        attempt: 1,
        at: '2027-02-01T10:00:00.000Z',
      },
    ]);
    expect(eventsOf(payment)).toContain('RefundOwedEvent');
  });

  it('keeps the reason as given, without its surrounding spaces, and takes one of 200 characters', () => {
    const payment = paid(due());
    expect(refundFor(payment, 1, '  a day lost  ').isSuccess()).toBe(true);
    expect(payment.refunds[0]?.reason).toBe('a day lost');

    const longest = paid(due());
    expect(refundFor(longest, 1, 'é'.repeat(200)).isSuccess()).toBe(true);
  });

  it('is refused unless the booking is paid, for a whole amount of at least 1, with a reason of 1 to 200 characters', () => {
    expect(refundFor(due(), 1000).error).toBeInstanceOf(PaymentNotPaid);
    expect(refundFor(pending(due()), 1000).error).toBeInstanceOf(PaymentNotPaid);

    const payment = paid(due());
    expect(refundFor(payment, 0).error).toBeInstanceOf(InvalidRefundAmount);
    expect(refundFor(payment, 10.5).error).toBeInstanceOf(InvalidRefundAmount);
    expect(refundFor(payment, '1000' as unknown as number).error).toBeInstanceOf(InvalidRefundAmount);
    expect(refundFor(payment, 1000, '   ').error).toBeInstanceOf(InvalidRefundReason);
    expect(refundFor(payment, 1000, 'x'.repeat(201)).error).toBeInstanceOf(InvalidRefundReason);
    expect(payment.refunds).toEqual([]);
  });

  it('never refunds more than was paid, in all of the refunds of the booking together', () => {
    const payment = paid(due());
    expect(refundFor(payment, booking.amount).isSuccess()).toBe(true);

    const again = refundFor(payment, 1);
    expect(again.error).toBeInstanceOf(RefundExceedsPaid);
    expect(payment.refunds).toHaveLength(1);
  });

  it('counts the cancellation together with the host, and caps what a cancellation owes at what is left', () => {
    const payment = paid(due());
    expect(refundFor(payment, 5000).isSuccess()).toBe(true);
    payment.cancel(9000, new Date());
    expect(payment.refunds.map(refund => [refund.by, refund.amount])).toEqual([
      ['host-1', 5000],
      [null, 7000],
    ]);

    expect(refundFor(payment, 1).error).toBeInstanceOf(RefundExceedsPaid);
  });

  it('refunds the rest of a payment after a lapse, not the whole again', () => {
    const payment = paid(due());
    expect(refundFor(payment, 4000).isSuccess()).toBe(true);
    payment.lapse(new Date());
    expect(payment.refunds.map(refund => [refund.by, refund.amount])).toEqual([
      ['host-1', 4000],
      [null, booking.amount - 4000],
    ]);
  });

  it('matches each provider answer to its own refund, so two of one amount are told apart', () => {
    const payment = paid(due());
    refundFor(payment, 1000);
    refundFor(payment, 1000);
    const [a, b] = payment.refunds.map(refund => refund.id);

    expect(payment.requestRefund(a!, providerRefund({ id: 're_a', amount: 1000 })).isSuccess()).toBe(true);
    expect(payment.requestRefund(b!, providerRefund({ id: 're_b', amount: 1000 })).isSuccess()).toBe(true);
    expect(payment.receiveRefundSucceeded({ id: 're_b', payment: 'pay_1', amount: 1000 }).isSuccess()).toBe(true);

    expect(payment.refunds.map(refund => refund.status)).toEqual(['pending', 'refunded']);
    expect(payment.refunded).toBe(1000);

    payment.receiveRefundFailed({ id: 're_a', amount: 1000 });
    expect(payment.refunds.map(refund => [refund.status, refund.attempt])).toEqual([
      ['owed', 2],
      ['refunded', 1],
    ]);
  });

  it('is owed again, under a new key, when the provider refuses it', () => {
    const payment = paid(due());
    refundFor(payment, 1000);
    const id = payment.refunds[0]!.id;
    payment.requestRefund(id, providerRefund({ amount: 1000 }));

    payment.receiveRefundFailed({ id: 're_1', amount: 1000 });
    expect(payment.owedRefunds).toEqual([expect.objectContaining({ id, status: 'owed', attempt: 2 })]);
  });

  it('is kept through the snapshot, with its reason and its account', () => {
    const payment = paid(due());
    refundFor(payment, 1000);
    const restored = Payment.fromSnapshot(payment.toSnapshot());

    expect(restored.refunds).toEqual(payment.refunds);
    expect(restored.listingId).toBe('listing-1');
  });
});

describe('a claim decided for the traveller with an amount (request 72, ADR 75)', () => {
  const claim = { claimId: 'claim-1', note: '  Damaged window  ', by: 'admin-1' };

  it('owes the amount decided, under the claim, by the administrator, with the note as its reason', () => {
    const payment = paid(due());
    const owed = payment.refundForClaim({ ...claim, amount: 3000 }, new Date());

    expect(owed.isFailure()).toBe(false);
    expect(payment.refunds).toEqual([
      expect.objectContaining({
        amount: 3000,
        status: 'owed',
        by: 'admin-1',
        reason: 'Damaged window',
        claimId: 'claim-1',
      }),
    ]);
  });

  it('owes no more than is still refundable of what was paid', () => {
    const payment = paid(due());
    payment.refundByHost({ amount: 10000, reason: 'Host gift', by: 'host-1', payoutOpened: false }, new Date());
    payment.refundForClaim({ ...claim, amount: 5000 }, new Date());

    expect(payment.refunds.map(refund => [refund.amount, refund.claimId])).toEqual([
      [10000, null],
      [2000, 'claim-1'],
    ]);
  });

  it('owes nothing when nothing is left to refund, and nothing on a payment that is not paid', () => {
    const payment = paid(due());
    payment.refundByHost({ amount: 12000, reason: 'Host gift', by: 'host-1', payoutOpened: false }, new Date());
    expect(payment.refundForClaim({ ...claim, amount: 1000 }, new Date()).data).toBeNull();
    expect(payment.refunds).toHaveLength(1);

    expect(due().refundForClaim({ ...claim, amount: 1000 }, new Date()).data).toBeNull();
  });

  it('is owed once per claim, however often the decision is heard', () => {
    const payment = paid(due());
    payment.refundForClaim({ ...claim, amount: 3000 }, new Date());
    const again = payment.refundForClaim({ ...claim, amount: 3000 }, new Date());

    expect(payment.refunds).toHaveLength(1);
    expect(again.data).toEqual(expect.objectContaining({ claimId: 'claim-1', amount: 3000 }));
  });

  it('refuses an amount that is not a whole number of cents above zero', () => {
    const payment = paid(due());
    expect(payment.refundForClaim({ ...claim, amount: 0 }, new Date()).isFailure()).toBe(true);
    expect(payment.refundForClaim({ ...claim, amount: 1.5 }, new Date()).isFailure()).toBe(true);
    expect(payment.refunds).toHaveLength(0);
  });
});

describe('A booking that passes the card fee on (feature 90)', () => {
  const withFee = () => {
    const result = Payment.due({ ...booking, hostId: 'host-1', checkIn: '2027-02-01', amount: 12167, cardFee: 167 });
    if (result.isFailure()) throw new Error('the payment should be due');
    return result.data;
  };
  const paidWithFee = () => {
    const payment = withFee();
    payment.start({
      id: 'pay_1',
      amount: 12167,
      reference: booking.bookingId,
      status: 'requires_payment',
      payUrl: 'https://provider.test/pay/pay_1',
    });
    const succeeded = payment.receiveSucceeded({ amount: 12167, fee: 167 }, new Date());
    if (succeeded.isFailure()) throw new Error('the payment should succeed');
    payment.pullDomainEvents();
    return payment;
  };

  it('keeps the line through the snapshot, and reprices it with the booking while it is due', () => {
    const payment = withFee();
    expect(payment.cardFee).toBe(167);
    expect(payment.toSnapshot().cardFee).toBe(167);

    payment.reprice(24300, { checkIn: '2027-02-01', touristTax: 0, cardFee: 334 }, new Date());
    expect(payment.cardFee).toBe(334);
    payment.reprice(12000, { checkIn: '2027-02-01', touristTax: 0 }, new Date());
    expect(payment.cardFee).toBe(0);
  });

  it('owes a cancellation back no more than what was paid less the line', () => {
    const payment = paidWithFee();

    payment.cancel(12167, new Date());

    expect(first(payment).amount).toBe(12000);
  });

  it('owes a cancellation under way when the payment succeeds no more than what was paid less the line', () => {
    const payment = withFee();
    payment.start({
      id: 'pay_1',
      amount: 12167,
      reference: booking.bookingId,
      status: 'requires_payment',
      payUrl: 'https://provider.test/pay/pay_1',
    });
    payment.cancel(12167, new Date());

    payment.receiveSucceeded({ amount: 12167, fee: 167 }, new Date());

    expect(first(payment).amount).toBe(12000);
  });

  it('refuses the refunds of the booking together more than what was paid less the line', () => {
    const payment = paidWithFee();
    const first = payment.refundByHost(
      { amount: 10000, reason: 'Broken heating', by: 'host-1', payoutOpened: false },
      new Date(),
    );
    expect(first.isSuccess()).toBe(true);

    const more = payment.refundByHost({ amount: 2001, reason: 'More', by: 'host-1', payoutOpened: false }, new Date());
    expect(more.isFailure()).toBe(true);
    if (more.isSuccess()) return;
    expect(more.error.type).toBe('RefundExceedsPaid');
    expect(
      payment
        .refundByHost({ amount: 2000, reason: 'All of it', by: 'host-1', payoutOpened: false }, new Date())
        .isSuccess(),
    ).toBe(true);
  });

  it('owes a claim no more than what was paid less the line', () => {
    const payment = paidWithFee();

    const refund = payment.refundForClaim({ claimId: 'claim-1', amount: 99999, note: '', by: 'admin-1' }, new Date());

    expect(refund.isSuccess() && refund.data?.amount).toBe(12000);
  });

  it('still refunds a payment that succeeds after its booking lapsed whole, the line included', () => {
    const payment = withFee();
    payment.start({
      id: 'pay_1',
      amount: 12167,
      reference: booking.bookingId,
      status: 'requires_payment',
      payUrl: 'https://provider.test/pay/pay_1',
    });
    payment.lapse(new Date());

    payment.receiveSucceeded({ amount: 12167, fee: 167 }, new Date());

    expect(first(payment).amount).toBe(12167);
  });

  it('pays the host what was paid, less the provider’s fee, which is the line', () => {
    const payment = paidWithFee();

    expect(payment.hostPayoutOn('2027-02-01')).toBe(12000);
  });
});
