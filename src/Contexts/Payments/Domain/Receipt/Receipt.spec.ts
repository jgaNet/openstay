import { Receipt } from '@Contexts/Payments/Domain/Receipt/Receipt';
import { ReceiptIssuedEvent } from '@Contexts/Payments/Domain/Receipt/Events/ReceiptEvents';

const issued = (overrides: Partial<Parameters<typeof Receipt.issue>[0]> = {}) =>
  Receipt.issue({
    number: 1,
    kind: 'payment',
    bookingId: 'booking-1',
    payerId: 'traveller-1',
    amount: 36000,
    at: '2026-11-03T10:00:00.000Z',
    providerEventId: 'evt_1',
    ...overrides,
  });

describe('a receipt', () => {
  it('is issued for a confirmed movement, with its number, kind, booking, payer, amount and time, and records ReceiptIssued', () => {
    const result = issued({ number: 7, kind: 'refund', amount: 1500 });

    expect(result.isFailure()).toBe(false);
    const receipt = result.data as Receipt;
    expect(receipt.number).toBe(7);
    expect(receipt.kind).toBe('refund');
    expect(receipt.bookingId).toBe('booking-1');
    expect(receipt.payerId).toBe('traveller-1');
    expect(receipt.amount).toBe(1500);
    expect(receipt.at).toBe('2026-11-03T10:00:00.000Z');

    const events = receipt.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(ReceiptIssuedEvent);
    expect(events[0].payload).toMatchObject({
      number: 7,
      kind: 'refund',
      bookingId: 'booking-1',
      payerId: 'traveller-1',
      amount: 1500,
    });
  });

  it('refuses a number that is not a whole number from one', () => {
    expect(issued({ number: 0 }).isFailure()).toBe(true);
    expect(issued({ number: -3 }).isFailure()).toBe(true);
    expect(issued({ number: 1.5 }).isFailure()).toBe(true);
  });

  it('refuses a kind that is neither a payment nor a refund', () => {
    expect(issued({ kind: 'tip' as 'payment' }).isFailure()).toBe(true);
  });

  it('refuses an amount that is not a positive whole number of cents, a refund included', () => {
    expect(issued({ amount: 0 }).isFailure()).toBe(true);
    expect(issued({ amount: -500 }).isFailure()).toBe(true);
    expect(issued({ amount: 10.5 }).isFailure()).toBe(true);
  });

  it('refuses a receipt without its booking, payer, time or provider event', () => {
    expect(issued({ bookingId: ' ' }).isFailure()).toBe(true);
    expect(issued({ payerId: '' }).isFailure()).toBe(true);
    expect(issued({ at: '' }).isFailure()).toBe(true);
    expect(issued({ providerEventId: '' }).isFailure()).toBe(true);
  });
});
