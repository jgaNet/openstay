import { Payment, PaymentStatus } from '@Contexts/Payments/Domain/Payment/Payment';

const due = (): Payment =>
  Payment.due({
    bookingId: 'booking-1',
    listingId: 'listing-1',
    hostId: 'host-1',
    checkIn: '2030-01-01',
    city: 'Lisbon',
    touristTax: 0,
    travellerId: 'traveller-1',
    amount: 23300,
  });

const eventNames = (payment: Payment): string[] => payment.pullDomainEvents().map(event => event.constructor.name);

describe('a payment the host declared paid', () => {
  it('is declared from due, and never verified: no provider payment, no url', () => {
    const payment = due();
    payment.pullDomainEvents();

    expect(payment.declareDirectly().isFailure()).toBe(false);
    expect(payment.toSnapshot()).toMatchObject({
      status: PaymentStatus.DECLARED,
      providerPaymentId: null,
      payUrl: null,
    });
    expect(payment.isDeclared()).toBe(true);
    expect(payment.isPaid()).toBe(false);
    expect(eventNames(payment)).toEqual(['PaymentDeclaredEvent']);
  });

  it('is declared once: a second declaration is refused, as a payment that is no longer due', () => {
    const payment = due();
    payment.declareDirectly();
    expect(payment.declareDirectly().isFailure()).toBe(true);
  });

  it('cannot be declared once paid, or while it is under way with the provider', () => {
    const paid = due();
    paid.start({ providerPaymentId: 'pay_1', payUrl: 'https://provider.test/pay/pay_1' });
    paid.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });
    expect(paid.declareDirectly().isFailure()).toBe(true);

    const under = due();
    under.start({ providerPaymentId: 'pay_2', payUrl: 'https://provider.test/pay/pay_2' });
    expect(under.declareDirectly().isFailure()).toBe(true);
  });

  it('does not lapse with its booking', () => {
    const payment = due();
    payment.declareDirectly();
    payment.lapse();
    expect(payment.toSnapshot().status).toBe(PaymentStatus.DECLARED);
  });

  it('gives no payout, however long after its check-in', () => {
    const payment = due();
    payment.declareDirectly();
    expect(payment.payoutFor(new Date('2031-01-01T00:00:00Z'))).toBeUndefined();
  });

  it('is not refunded through the provider when its booking is cancelled, and stays declared', () => {
    const payment = due();
    payment.declareDirectly();
    payment.cancel({ refundable: 23300, refundableTax: 0 });

    expect(payment.toSnapshot().status).toBe(PaymentStatus.DECLARED);
    expect(payment.refundsOwed()).toEqual([]);
    expect(payment.toSnapshot().refunds).toEqual([]);
  });

  it('ignores the provider: a word about a payment it never had is not paid', () => {
    const payment = due();
    payment.declareDirectly();
    payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });
    payment.providerFailed({ providerPaymentId: 'pay_1', reason: 'declined' });
    expect(payment.toSnapshot().status).toBe(PaymentStatus.DECLARED);
  });

  it('cannot be refunded, as nothing was paid through OpenStay', () => {
    const payment = due();
    payment.declareDirectly();
    expect(payment.refundBooking({ amount: 100, reason: 'Late', by: 'host-1' }).isFailure()).toBe(true);
  });
});
