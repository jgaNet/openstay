import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';
import { PaymentSucceededEvent, RefundSucceededEvent } from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';

/** A booking of 20 800 cents, 800 of it the tourist tax, paid through the provider. */
const paid = (): Payment => {
  const payment = Payment.due({
    bookingId: 'booking-1',
    listingId: 'listing-1',
    hostId: 'host-1',
    checkIn: '2030-02-10',
    city: 'Lisbon',
    travellerId: 'traveller-1',
    amount: 20800,
    touristTax: 800,
  });
  payment.start({ providerPaymentId: 'pay_1', payUrl: 'https://provider.test/pay/pay_1' });
  payment.pullDomainEvents();
  return payment;
};

const of = <T>(events: unknown[], type: new (...args: never[]) => T): T[] =>
  events.filter((event): event is T => event instanceof type);

describe('the tourist tax a payment carries', () => {
  it('goes with the event that says the payment is paid, with its city and its check-in', () => {
    const payment = paid();
    payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });
    const [succeeded] = of<PaymentSucceededEvent>(payment.pullDomainEvents(), PaymentSucceededEvent);
    expect(succeeded.payload).toMatchObject({
      touristTax: 800,
      city: 'Lisbon',
      checkIn: '2030-02-10',
      hostId: 'host-1',
    });
  });

  it('is given back with a cancellation, the refund that gives it back carrying the tax part of it', () => {
    const payment = paid();
    payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });
    payment.pullDomainEvents();
    payment.cancel({ refundable: 20800, refundableTax: 800 });
    expect(payment.toSnapshot().refunds).toEqual([expect.objectContaining({ amount: 20800, tax: 800, by: null })]);

    payment.refundRequested({ refundId: payment.toSnapshot().refunds[0].id, providerRefundId: 're_1' });
    payment.refundSucceeded({ providerPaymentId: 'pay_1', providerRefundId: 're_1', amount: 20800 });
    const [refunded] = of<RefundSucceededEvent>(payment.pullDomainEvents(), RefundSucceededEvent);
    expect(refunded.payload).toMatchObject({ taxRefunded: 800, city: 'Lisbon', checkIn: '2030-02-10' });
  });

  it('is never given back beyond what the cancellation refunds of it', () => {
    const payment = paid();
    payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });
    payment.cancel({ refundable: 500, refundableTax: 800 });
    expect(payment.toSnapshot().refunds[0]).toMatchObject({ amount: 500, tax: 500 });
  });

  it('is not given back by a refund the host makes', () => {
    const payment = paid();
    payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });
    payment.refundBooking({ amount: 5000, reason: 'A broken shower', by: 'host-1' });
    expect(payment.toSnapshot().refunds[0]).toMatchObject({ amount: 5000, tax: 0 });
  });

  it('is owed back whole when the provider takes a payment after its booking lapsed', () => {
    const payment = paid();
    payment.lapse();
    payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });
    expect(payment.toSnapshot().refunds).toEqual([expect.objectContaining({ amount: 20800, tax: 800, by: null })]);
  });
});
