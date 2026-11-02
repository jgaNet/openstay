import { Payment, PaymentStatus, RefundState } from '@Contexts/Payments/Domain/Payment/Payment';

const paid = (amount = 20000): Payment => {
  const payment = Payment.due({
    bookingId: 'booking-1',
    listingId: 'listing-1',
    hostId: 'host-1',
    checkIn: '2030-01-01',
    city: 'Lisbon',
    touristTax: 0,
    travellerId: 'traveller-1',
    amount,
  });
  payment.start({ providerPaymentId: 'pay_1', payUrl: 'https://provider.test/pay/pay_1' });
  payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });
  return payment;
};

const events = (payment: Payment): string[] => payment.pullDomainEvents().map(event => event.constructor.name);

const at = new Date('2026-11-02T10:00:00.000Z');

describe('the refund of a cancelled booking', () => {
  it('is owed what the cancellation says, pending once asked, and refunded only when the provider says it succeeded', () => {
    const payment = paid();
    payment.pullDomainEvents();
    payment.cancel({ refundable: 15000, refundableTax: 0, at });
    const [owed] = payment.refundsOwed();
    expect(owed).toEqual({
      refundId: expect.any(String),
      providerPaymentId: 'pay_1',
      amount: 15000,
      bookingId: 'booking-1',
      attempt: 0,
    });

    payment.refundRequested({ refundId: owed.refundId, providerRefundId: 're_1' });
    expect(payment.toSnapshot().refunds).toEqual([
      expect.objectContaining({ id: owed.refundId, state: RefundState.PENDING, providerRefundId: 're_1', by: null }),
    ]);
    expect(payment.refundsOwed()).toEqual([]);

    payment.refundSucceeded({ providerPaymentId: 'pay_1', providerRefundId: 're_1', amount: 15000 });
    expect(payment.toSnapshot().refunds[0]).toMatchObject({ state: RefundState.REFUNDED, reason: 'Booking cancelled' });
    expect(payment.refunded).toBe(15000);
    expect(events(payment)).toEqual(['RefundOwedEvent', 'RefundRequestedEvent', 'RefundSucceededEvent']);
  });

  it('is owed again as a new attempt when the provider says it failed', () => {
    const payment = paid();
    payment.cancel({ refundable: 15000, refundableTax: 0 });
    const [first] = payment.refundsOwed();
    payment.refundRequested({ refundId: first.refundId, providerRefundId: 're_1' });
    payment.refundFailed({ providerPaymentId: 'pay_1', providerRefundId: 're_1' });

    expect(payment.refundsOwed()).toEqual([
      expect.objectContaining({ refundId: first.refundId, amount: 15000, attempt: 1 }),
    ]);
    expect(payment.refunded).toBe(0);

    payment.refundRequested({ refundId: first.refundId, providerRefundId: 're_2' });
    payment.refundSucceeded({ providerPaymentId: 'pay_1', providerRefundId: 're_2', amount: 15000 });
    expect(payment.toSnapshot().refunds[0].state).toBe(RefundState.REFUNDED);
    expect(payment.refunded).toBe(15000);
  });

  it('ignores a word about another refund, another amount or a refund not pending', () => {
    const payment = paid();
    payment.cancel({ refundable: 15000, refundableTax: 0 });
    const [owed] = payment.refundsOwed();
    payment.refundRequested({ refundId: owed.refundId, providerRefundId: 're_1' });

    payment.refundSucceeded({ providerPaymentId: 'pay_1', providerRefundId: 're_other', amount: 15000 });
    payment.refundSucceeded({ providerPaymentId: 'pay_1', providerRefundId: 're_1', amount: 20000 });
    payment.refundFailed({ providerPaymentId: 'pay_other', providerRefundId: 're_1' });
    expect(payment.toSnapshot().refunds[0]).toMatchObject({ state: RefundState.PENDING, providerRefundId: 're_1' });
    expect(payment.refunded).toBe(0);
  });

  it('a provider that ran the refund before the payment heard its id is heard by the amount owed', () => {
    const payment = paid();
    payment.cancel({ refundable: 15000, refundableTax: 0 });
    payment.refundSucceeded({ providerPaymentId: 'pay_1', providerRefundId: 're_early', amount: 15000 });
    expect(payment.refunded).toBe(15000);
  });

  it('never exceeds what was paid, and a refundable amount of zero owes nothing', () => {
    const over = paid();
    over.cancel({ refundable: 99999, refundableTax: 0 });
    expect(over.refundsOwed()[0]?.amount).toBe(20000);

    const none = paid();
    none.cancel({ refundable: 0, refundableTax: 0 });
    expect(none.refundsOwed()).toEqual([]);
    expect(none.toSnapshot().refunds).toEqual([]);
  });

  it('is owed once: a second cancellation word changes nothing', () => {
    const payment = paid();
    payment.cancel({ refundable: 15000, refundableTax: 0 });
    payment.cancel({ refundable: 5000, refundableTax: 0 });
    expect(payment.refundsOwed().map(refund => refund.amount)).toEqual([15000]);
  });

  it('owes nothing for a payment never paid; what the provider takes of it afterwards is owed back whole', () => {
    const payment = Payment.due({
      bookingId: 'booking-1',
      listingId: 'listing-1',
      hostId: 'host-1',
      checkIn: '2030-01-01',
      city: 'Lisbon',
      touristTax: 0,
      travellerId: 'traveller-1',
      amount: 20000,
    });
    payment.start({ providerPaymentId: 'pay_1', payUrl: 'https://provider.test/pay/pay_1' });
    payment.cancel({ refundable: 15000, refundableTax: 0 });
    expect(payment.refundsOwed()).toEqual([]);
    expect(payment.toSnapshot().status).toBe(PaymentStatus.LAPSED);

    payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });
    expect(payment.refundsOwed()).toEqual([expect.objectContaining({ amount: 20000 })]);
  });
});

describe('the host refunds a paid booking', () => {
  it('refunds any amount of at least one cent, with a reason, owed until the provider takes it, and answers its id', () => {
    const payment = paid();
    payment.pullDomainEvents();
    const refunded = payment.refundBooking({ amount: 1, reason: 'A broken shower', by: 'host-1', at });

    expect(refunded.isFailure()).toBe(false);
    expect(refunded.data).toEqual(expect.any(String));
    expect(payment.toSnapshot().refunds).toEqual([
      {
        id: refunded.data,
        amount: 1,
        reason: 'A broken shower',
        by: 'host-1',
        state: RefundState.OWED,
        providerRefundId: null,
        attempts: 0,
        tax: 0,
        at: '2026-11-02T10:00:00.000Z',
      },
    ]);
    expect(events(payment)).toEqual(['RefundOwedEvent']);
  });

  it('refunds a booking that was cancelled too, and never more than was paid in all', () => {
    const payment = paid(20000);
    payment.cancel({ refundable: 15000, refundableTax: 0 });
    expect(payment.refundBooking({ amount: 5000, reason: 'A day lost', by: 'host-1' }).isFailure()).toBe(false);

    const refused = payment.refundBooking({ amount: 1, reason: 'One more cent', by: 'host-1' });
    expect(refused.isFailure()).toBe(true);
    expect(refused.error?.type).toBe('RefundExceedsPaid');
    expect(payment.refundsOwed().map(refund => refund.amount)).toEqual([15000, 5000]);
  });

  it('counts the refunds owed, pending and refunded together, so that the whole of what was paid can be given back once', () => {
    const payment = paid(20000);
    const first = payment.refundBooking({ amount: 12000, reason: 'Broken', by: 'host-1' }).data!;
    payment.refundRequested({ refundId: first, providerRefundId: 're_1' });
    payment.refundSucceeded({ providerPaymentId: 'pay_1', providerRefundId: 're_1', amount: 12000 });

    expect(payment.refundBooking({ amount: 8001, reason: 'Too much', by: 'host-1' }).isFailure()).toBe(true);
    expect(payment.refundBooking({ amount: 8000, reason: 'The rest', by: 'host-1' }).isFailure()).toBe(false);
    expect(payment.refundBooking({ amount: 1, reason: 'Nothing left', by: 'host-1' }).isFailure()).toBe(true);
  });

  it('refuses an amount under one cent, and a reason that is not 1 to 200 characters', () => {
    const payment = paid();
    expect(payment.refundBooking({ amount: 0, reason: 'Nothing', by: 'host-1' }).error?.type).toBe(
      'RefundAmountTooSmall',
    );
    expect(payment.refundBooking({ amount: 1.5, reason: 'Half', by: 'host-1' }).error?.type).toBe(
      'RefundAmountTooSmall',
    );
    expect(payment.refundBooking({ amount: 100, reason: '', by: 'host-1' }).error?.type).toBe('RefundReasonInvalid');
    expect(payment.refundBooking({ amount: 100, reason: 'x'.repeat(201), by: 'host-1' }).error?.type).toBe(
      'RefundReasonInvalid',
    );
    expect(payment.refundBooking({ amount: 100, reason: 'x'.repeat(200), by: 'host-1' }).isFailure()).toBe(false);
  });

  it('refuses a booking whose payment is not paid, whatever its booking status', () => {
    const due = Payment.due({
      bookingId: 'booking-1',
      listingId: 'listing-1',
      hostId: 'host-1',
      checkIn: '2030-01-01',
      city: 'Lisbon',
      touristTax: 0,
      travellerId: 'traveller-1',
      amount: 20000,
    });
    expect(due.refundBooking({ amount: 100, reason: 'Early', by: 'host-1' }).error?.type).toBe('BookingNotPaid');

    const lapsed = Payment.due({
      bookingId: 'booking-2',
      listingId: 'listing-1',
      hostId: 'host-1',
      checkIn: '2030-01-01',
      city: 'Lisbon',
      touristTax: 0,
      travellerId: 'traveller-1',
      amount: 20000,
    });
    lapsed.lapse();
    expect(lapsed.refundBooking({ amount: 100, reason: 'Late', by: 'host-1' }).error?.type).toBe('BookingNotPaid');
  });

  it('is a refund the cancellation does not make again, and is kept as the host made it through a snapshot', () => {
    const payment = paid();
    payment.refundBooking({ amount: 500, reason: 'Storm', by: 'manager-1', at });
    payment.cancel({ refundable: 1000, refundableTax: 0 });

    const rebuilt = Payment.fromSnapshot(payment.toSnapshot());
    expect(rebuilt.refundsOwed().map(refund => [refund.amount, refund.attempt])).toEqual([
      [500, 0],
      [1000, 0],
    ]);
    expect(rebuilt.toSnapshot().refunds.map(refund => refund.by)).toEqual(['manager-1', null]);
  });
});
