import { Payment } from './Payment';

const DUE = {
  bookingId: 'booking-1',
  travellerId: 'traveller-1',
  listingId: 'listing-1',
  hostId: 'host-1',
  checkIn: '2026-11-10',
  amount: 30000,
  dueBy: '2026-11-03T10:00:00.000Z',
};

/** A payment due for the booking, as Booking confirmed it. */
function due(overrides: Partial<typeof DUE> = {}): Payment {
  const created = Payment.due({ ...DUE, ...overrides });
  if (created.isFailure()) throw new Error('the payment should be due');
  return created.data;
}

/** A payment the provider made under way, waiting for the traveller (ADR 33). */
function pending(): Payment {
  const payment = due();
  const started = payment.start({
    id: 'pay_1',
    amount: payment.amount,
    reference: 'booking-1',
    status: 'requires_payment',
    payUrl: 'https://provider.test/pay/pay_1',
  });
  if (started.isFailure()) throw new Error('the payment should start');
  return payment;
}

describe('Payment: declared paid directly by its host (ADR 40)', () => {
  it('moves a due payment to declared and records PaymentDeclared', () => {
    const payment = due();

    expect(payment.declarePaid().isFailure()).toBe(false);

    expect(payment.status).toBe('declared');
    expect(payment.providerPaymentId).toBeNull();
    const events = payment.pullDomainEvents();
    expect(events.map(event => event.constructor.name)).toEqual(['PaymentDueEvent', 'PaymentDeclaredEvent']);
  });

  it('is nothing new when the payment is already declared', () => {
    const payment = due();
    payment.declarePaid();
    payment.pullDomainEvents();

    expect(payment.declarePaid().isFailure()).toBe(false);
    expect(payment.pullDomainEvents()).toEqual([]);
  });

  it('refuses a payment under way, because the provider has it', () => {
    const payment = pending();

    expect(payment.declarePaid().isFailure()).toBe(true);
    expect(payment.status).toBe('pending');
  });

  it('refuses a payment already paid through Port Ouvert', () => {
    const payment = pending();
    payment.receiveSucceeded({ amount: payment.amount, fee: 0 }, new Date());

    expect(payment.declarePaid().isFailure()).toBe(true);
    expect(payment.status).toBe('paid');
  });

  it('refuses a payment of a booking that lapsed', () => {
    const payment = due();
    payment.lapse(new Date());

    expect(payment.declarePaid().isFailure()).toBe(true);
    expect(payment.status).toBe('due');
  });

  it('is never moved by the provider: a success or a failure for it changes nothing', () => {
    const payment = due();
    payment.declarePaid();

    expect(payment.receiveSucceeded({ amount: payment.amount, fee: 0 }, new Date()).isFailure()).toBe(false);
    payment.receiveFailed('card declined');

    expect(payment.status).toBe('declared');
    expect(payment.hostPayoutOn('2026-11-10')).toBe(0);
  });

  it('is not asked of the provider: it cannot start', () => {
    const payment = due();
    payment.declarePaid();

    const started = payment.start({
      id: 'pay_2',
      amount: payment.amount,
      reference: 'booking-1',
      status: 'requires_payment',
      payUrl: 'https://provider.test/pay/pay_2',
    });

    expect(started.isFailure()).toBe(true);
    expect(payment.status).toBe('declared');
  });

  it('owes no payout and no refund through the provider, and a cancellation refunds nothing', () => {
    const payment = due();
    payment.declarePaid();
    payment.cancel(30000, new Date());

    expect(payment.refunds).toEqual([]);
    expect(payment.owedRefunds).toEqual([]);
    expect(
      payment
        .refundByHost({ amount: 1000, reason: 'a broken lamp', by: 'host-1', payoutOpened: false }, new Date())
        .isFailure(),
    ).toBe(true);
  });
});
