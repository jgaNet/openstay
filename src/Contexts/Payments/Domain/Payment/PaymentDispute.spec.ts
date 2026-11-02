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
const events = (payment: Payment): string[] => payment.pullDomainEvents().map(event => event.constructor.name);

describe('Payment: a dispute', () => {
  it('reads disputed, and holds its payout, once the dispute is opened', () => {
    const payment = paid();
    payment.pullDomainEvents();

    payment.disputeOpened({ providerPaymentId: 'pay_1', disputeId: 'dp_1', amount: 20000 });

    expect(payment.disputed).toBe(true);
    expect(payment.disputeOutcome).toBeNull();
    expect(payment.payoutHeld()).toBe(true);
    expect(payment.payoutFor(day('2030-01-11'))).toBeUndefined();
    expect(events(payment)).toEqual(['DisputeOpenedEvent']);
  });

  it('pays the host as before when the dispute is won, and reads no longer disputed', () => {
    const payment = paid();
    payment.disputeOpened({ providerPaymentId: 'pay_1', disputeId: 'dp_1', amount: 20000 });
    payment.pullDomainEvents();

    payment.disputeClosed({ providerPaymentId: 'pay_1', disputeId: 'dp_1', outcome: 'won' });

    expect(payment.disputed).toBe(false);
    expect(payment.disputeOutcome).toBe('won');
    expect(payment.payoutHeld()).toBe(false);
    expect(payment.payoutFor(day('2030-01-11'))).toEqual({ bookingId: 'booking-1', hostId: 'host-1', amount: 19700 });
    expect(events(payment)).toEqual(['DisputeClosedEvent']);
  });

  it('never pays the host once the dispute is lost, and records the disputed amount with the host and the moment', () => {
    const payment = paid();
    payment.disputeOpened({ providerPaymentId: 'pay_1', disputeId: 'dp_1', amount: 20000 });
    payment.pullDomainEvents();

    payment.disputeClosed({
      providerPaymentId: 'pay_1',
      disputeId: 'dp_1',
      outcome: 'lost',
      at: new Date('2030-02-01T10:00:00Z'),
    });

    expect(payment.disputed).toBe(false);
    expect(payment.disputeOutcome).toBe('lost');
    expect(payment.payoutHeld()).toBe(true);
    expect(payment.payoutFor(day('2030-01-11'))).toBeUndefined();

    const [closed] = payment.pullDomainEvents() as unknown as { payload: Record<string, unknown> }[];
    expect(closed.payload).toMatchObject({
      disputeId: 'dp_1',
      disputeAmount: 20000,
      outcome: 'lost',
      hostId: 'host-1',
      at: '2030-02-01T10:00:00.000Z',
    });
  });

  it('changes no payout already made: a dispute on a paid booking holds nothing that was paid out', () => {
    const payment = paid();
    payment.disputeOpened({ providerPaymentId: 'pay_1', disputeId: 'dp_1', amount: 20000 });
    payment.disputeClosed({ providerPaymentId: 'pay_1', disputeId: 'dp_1', outcome: 'won' });
    expect(payment.payoutFor(day('2030-01-11'))).toEqual({ bookingId: 'booking-1', hostId: 'host-1', amount: 19700 });
  });

  it('is opened only on a paid payment, once, and closed only by the dispute open on it', () => {
    const due = Payment.due({
      bookingId: 'booking-2',
      listingId: 'listing-1',
      hostId: 'host-1',
      checkIn: '2030-01-10',
      city: 'Lisbon',
      touristTax: 0,
      travellerId: 'traveller-1',
      amount: 20000,
    });
    due.disputeOpened({ providerPaymentId: 'pay_9', disputeId: 'dp_9', amount: 20000 });
    expect(due.disputed).toBe(false);

    const payment = paid();
    payment.disputeOpened({ providerPaymentId: 'pay_1', disputeId: 'dp_1', amount: 20000 });
    payment.disputeOpened({ providerPaymentId: 'pay_1', disputeId: 'dp_2', amount: 5000 });
    payment.disputeClosed({ providerPaymentId: 'pay_1', disputeId: 'dp_other', outcome: 'lost' });
    expect(payment.disputed).toBe(true);
    expect(payment.payoutHeld()).toBe(true);

    payment.disputeClosed({ providerPaymentId: 'pay_1', disputeId: 'dp_1', outcome: 'won' });
    payment.disputeClosed({ providerPaymentId: 'pay_1', disputeId: 'dp_1', outcome: 'lost' });
    expect(payment.disputeOutcome).toBe('won');
  });

  it('keeps the dispute in its snapshot, so that a payment read back is disputed still', () => {
    const payment = paid();
    payment.disputeOpened({ providerPaymentId: 'pay_1', disputeId: 'dp_1', amount: 20000 });
    const back = Payment.fromSnapshot(payment.toSnapshot());
    expect(back.disputed).toBe(true);
    expect(back.toSnapshot().dispute).toEqual({ id: 'dp_1', amount: 20000, outcome: null });
  });
});
