import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';

/** A paid payment of 20000 cents for a booking that checks in on 2030-01-10, with a provider fee of 300. */
const paid = (amount = 20000) => {
  const payment = Payment.due({
    bookingId: 'booking-1',
    listingId: 'listing-1',
    hostId: 'host-1',
    checkIn: '2030-01-10',
    city: 'Lisbon',
    touristTax: 0,
    travellerId: 'traveller-1',
    amount,
  });
  payment.start({ providerPaymentId: 'pay_1', payUrl: 'https://provider.test/pay/pay_1' });
  payment.providerSucceeded({ providerPaymentId: 'pay_1', fee: 300 });
  return payment;
};

const day = (iso: string) => new Date(`${iso}T12:00:00Z`);

describe('Payment: what its host is owed', () => {
  it('owes nothing until the booking is paid', () => {
    const payment = Payment.due({
      bookingId: 'booking-1',
      listingId: 'listing-1',
      hostId: 'host-1',
      checkIn: '2030-01-10',
      city: 'Lisbon',
      touristTax: 0,
      travellerId: 'traveller-1',
      amount: 20000,
    });
    expect(payment.payoutFor(day('2030-01-11'))).toBeUndefined();
  });

  it('owes the total less the provider fee once the check-in has begun in UTC, and not before', () => {
    const payment = paid();
    expect(payment.payoutFor(day('2030-01-09'))).toBeUndefined();
    expect(payment.payoutFor(day('2030-01-10'))).toEqual({ bookingId: 'booking-1', hostId: 'host-1', amount: 19700 });
    expect(payment.payoutFor(new Date('2030-01-10T00:00:00Z'))).toEqual({
      bookingId: 'booking-1',
      hostId: 'host-1',
      amount: 19700,
    });
  });

  it('owes less what was refunded, and nothing while a refund is still owed or pending', () => {
    const payment = paid();
    payment.refundBooking({ amount: 5000, reason: 'Early', by: 'host-1' });
    expect(payment.payoutFor(day('2030-01-10'))).toBeUndefined();

    const [refund] = payment.refundsOwed();
    payment.refundRequested({ refundId: refund.refundId, providerRefundId: 're_1' });
    expect(payment.payoutFor(day('2030-01-10'))).toBeUndefined();

    payment.refundSucceeded({ providerPaymentId: 'pay_1', providerRefundId: 're_1', amount: 5000 });
    expect(payment.payoutFor(day('2030-01-10'))).toEqual({ bookingId: 'booking-1', hostId: 'host-1', amount: 14700 });
  });

  it('owes nothing for a booking refunded in full, or one that lapsed unpaid', () => {
    const refunded = paid(20000);
    refunded.refundBooking({ amount: 20000, reason: 'Gone', by: 'host-1' });
    const [refund] = refunded.refundsOwed();
    refunded.refundRequested({ refundId: refund.refundId, providerRefundId: 're_1' });
    refunded.refundSucceeded({ providerPaymentId: 'pay_1', providerRefundId: 're_1', amount: 20000 });
    expect(refunded.payoutFor(day('2030-01-10'))).toBeUndefined();

    const lapsed = Payment.due({
      bookingId: 'booking-2',
      listingId: 'listing-1',
      hostId: 'host-1',
      checkIn: '2030-01-10',
      city: 'Lisbon',
      touristTax: 0,
      travellerId: 'traveller-1',
      amount: 20000,
    });
    lapsed.lapse();
    expect(lapsed.payoutFor(day('2030-01-10'))).toBeUndefined();
  });
});
