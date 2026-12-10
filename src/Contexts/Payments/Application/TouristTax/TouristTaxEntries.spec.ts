import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';

import { touristTaxEntry } from './TouristTaxEntries';

const DUE_BY = '2031-03-09T10:00:00.000Z';

function due(
  overrides: Partial<{ city: string | null; hostId: string | null; checkIn: string | null; touristTax: number }> = {},
) {
  const result = Payment.due({
    bookingId: 'booking-1',
    travellerId: 'traveller-1',
    listingId: 'listing-1',
    hostId: 'host-1',
    checkIn: '2031-03-10',
    city: 'Porto',
    touristTax: 1000,
    amount: 10000,
    dueBy: DUE_BY,
    ...overrides,
  });
  if (result.isFailure()) throw new Error('the payment should be due');
  return result.data;
}

/** A payment the provider said succeeded, for the booking's amount. */
function paid(payment: Payment): Payment {
  const started = payment.start({
    id: 'pay_1',
    amount: payment.amount,
    reference: 'booking-1',
    status: 'requires_payment',
    payUrl: 'https://provider.test/pay/pay_1',
  });
  if (started.isFailure()) throw new Error('the payment should start');
  const succeeded = payment.receiveSucceeded({ amount: payment.amount, fee: 360 }, new Date());
  if (succeeded.isFailure()) throw new Error('the payment should succeed');
  return payment;
}

/** Asks the host to refund `amount` and has the provider make it: the refund is then confirmed. */
function refunded(payment: Payment, amount: number, refundId: string): void {
  const owed = payment.refundByHost(
    { amount, reason: 'A late check-out', by: 'host-1', payoutOpened: false },
    new Date(),
  );
  if (owed.isFailure()) throw new Error('the refund should be owed');
  payment.requestRefund(owed.data.id, {
    id: refundId,
    payment: 'pay_1',
    amount,
    reference: 'booking-1',
    status: 'pending',
  });
  payment.receiveRefundSucceeded({ id: refundId, payment: 'pay_1', amount });
}

describe('The ledger takes down the tourist tax a paid booking carries (ADR 42)', () => {
  it('makes an entry for a payment the provider says is paid, with the tax the booking carried', () => {
    expect(touristTaxEntry(paid(due()))).toEqual({
      paymentId: expect.any(String),
      bookingId: 'booking-1',
      hostId: 'host-1',
      city: 'Porto',
      checkIn: '2031-03-10',
      tax: 1000,
      refunded: 0,
      collected: true,
    });
  });

  it('makes no entry for a payment still due, or one a host declared paid, which is never verified (ADR 40)', () => {
    expect(touristTaxEntry(due())).toBeNull();

    const declared = due();
    declared.declarePaid();
    expect(touristTaxEntry(declared)).toBeNull();
  });

  it('makes no entry for a booking with no tax, or with no city the tax could be counted for', () => {
    expect(touristTaxEntry(paid(due({ touristTax: 0 })))).toBeNull();
    expect(touristTaxEntry(paid(due({ city: null })))).toBeNull();
    expect(touristTaxEntry(paid(due({ hostId: null })))).toBeNull();
  });

  it('marks a payment that lapsed before the money came in as not collected: its late payment is refunded in full', () => {
    const payment = due();
    payment.lapse(new Date('2031-03-09T11:00:00.000Z'));
    expect(touristTaxEntry(paid(payment))).toMatchObject({ collected: false, tax: 1000 });
  });

  it('takes the tax off first when a refund is confirmed, so a refund of the rest leaves the tax counted', () => {
    const payment = paid(due());

    refunded(payment, 400, 're_1');
    expect(touristTaxEntry(payment)).toMatchObject({ tax: 1000, refunded: 400 });

    refunded(payment, 1000, 're_2');
    expect(touristTaxEntry(payment)).toMatchObject({ tax: 1000, refunded: 1000 });
  });
});
