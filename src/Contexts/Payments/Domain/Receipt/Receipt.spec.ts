import { describe, expect, it } from '@jest/globals';

import { Receipt, ReceiptKind } from '@Contexts/Payments/Domain/Receipt/Receipt';

const issue = (overrides: Partial<Parameters<typeof Receipt.issue>[0]> = {}) =>
  Receipt.issue({
    number: 7,
    fact: 'payment:pay_7',
    kind: ReceiptKind.PAYMENT,
    bookingId: 'booking-7',
    travellerId: 'traveller-7',
    amount: 20000,
    at: new Date('2030-01-02T10:00:00.000Z'),
    ...overrides,
  });

describe('Receipt', () => {
  it('is issued with its number, fact, kind, booking, traveller, amount and moment, and records ReceiptIssued', () => {
    const issued = issue();

    expect(issued.isFailure()).toBe(false);
    const receipt = issued.data as Receipt;
    expect(receipt.toSnapshot()).toEqual({
      id: expect.any(String),
      number: 7,
      fact: 'payment:pay_7',
      kind: 'payment',
      bookingId: 'booking-7',
      travellerId: 'traveller-7',
      amount: 20000,
      at: '2030-01-02T10:00:00.000Z',
    });
    const [event] = receipt.pullDomainEvents();
    expect(event.constructor.name).toBe('ReceiptIssuedEvent');
    expect(event.payload).toEqual({
      receiptId: receipt.toSnapshot().id,
      number: 7,
      kind: 'payment',
      bookingId: 'booking-7',
      travellerId: 'traveller-7',
      amount: 20000,
      at: '2030-01-02T10:00:00.000Z',
    });
  });

  it('refuses a number that is not from 1 up', () => {
    expect(issue({ number: 0 }).isFailure()).toBe(true);
    expect(issue({ number: -1 }).isFailure()).toBe(true);
    expect(issue({ number: 1.5 }).isFailure()).toBe(true);
  });

  it('refuses an amount under one cent, for a refund too', () => {
    expect(issue({ amount: 0 }).isFailure()).toBe(true);
    expect(issue({ kind: ReceiptKind.REFUND, fact: 'refund:re_1', amount: 5000 }).isFailure()).toBe(false);
    expect(issue({ kind: ReceiptKind.REFUND, fact: 'refund:re_1', amount: -5000 }).isFailure()).toBe(true);
  });
});
