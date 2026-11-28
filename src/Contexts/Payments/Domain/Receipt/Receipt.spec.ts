import { Receipt } from './Receipt';
import { ReceiptIssuedEvent } from './ReceiptEvents';

const fields = {
  number: 7,
  kind: 'payment',
  bookingId: 'bk_1',
  travellerId: 'tr_1',
  amount: 31000,
  at: new Date('2027-03-02T10:00:00.000Z'),
};

describe('Receipt', () => {
  it('is issued with its number, kind, booking, amount and date, and records one ReceiptIssued', () => {
    const issued = Receipt.issue(fields);
    expect(issued.isSuccess()).toBe(true);
    const receipt = issued.data as Receipt;

    expect(receipt.toSnapshot()).toEqual({
      id: expect.any(String),
      number: 7,
      kind: 'payment',
      bookingId: 'bk_1',
      travellerId: 'tr_1',
      amount: 31000,
      at: '2027-03-02T10:00:00.000Z',
    });
    const events = receipt.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(ReceiptIssuedEvent);
    expect(events[0].payload).toEqual({
      receiptId: receipt.toSnapshot().id,
      number: 7,
      kind: 'payment',
      bookingId: 'bk_1',
      amount: 31000,
    });
  });

  it('issues a refund as a refund, with a positive amount', () => {
    const receipt = Receipt.issue({ ...fields, number: 8, kind: 'refund', amount: 5000 }).data as Receipt;
    expect(receipt.toSnapshot()).toMatchObject({ kind: 'refund', amount: 5000 });
  });

  it.each([
    ['a number of zero', { number: 0 }],
    ['a number that is not whole', { number: 1.5 }],
    ['a number that is not a number', { number: '3' }],
    ['a kind that is neither', { kind: 'chargeback' }],
    ['an amount of zero', { amount: 0 }],
    ['a negative amount', { amount: -100 }],
    ['an amount that is not whole', { amount: 10.5 }],
    ['an invalid date', { at: new Date('not a date') }],
  ])('refuses %s, and records nothing', (_, override) => {
    const issued = Receipt.issue({ ...fields, ...override });
    expect(issued.isFailure()).toBe(true);
    expect(issued.error?.type).toBe('InvalidReceipt');
  });

  it('is rebuilt from storage without recording anything', () => {
    const snapshot = Receipt.issue(fields).data!.toSnapshot();
    const rebuilt = Receipt.fromSnapshot(snapshot);
    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });
});
