import { describe, expect, it } from '@jest/globals';

import { PaymentSnapshot, PaymentStatus, RefundState } from '@Contexts/Payments/Domain/Payment/Payment';
import { receiptsDue } from '@Contexts/Payments/Domain/Receipt/ReceiptsDue';

const snapshot = (overrides: Partial<PaymentSnapshot> = {}): PaymentSnapshot => ({
  id: 'a1e6f0c4-8f5d-4b8e-9d7a-2c1f3e4b5a60',
  bookingId: 'booking-1',
  listingId: 'listing-1',
  hostId: 'host-1',
  checkIn: '2030-01-01',
  city: 'Lisbon',
  travellerId: 'traveller-1',
  amount: 20000,
  touristTax: 0,
  status: PaymentStatus.PENDING,
  providerPaymentId: 'pay_1',
  payUrl: null,
  actionUrl: null,
  fee: 0,
  dispute: null,
  refunds: [],
  version: 1,
  ...overrides,
});

const refund = (state: RefundState) => ({
  id: 'refund-1',
  amount: 5000,
  reason: 'Late check-in',
  by: 'host-1',
  state,
  providerRefundId: 're_1',
  attempts: 0,
  tax: 0,
  at: '2030-01-02T00:00:00.000Z',
});

const notSucceeded = { paymentSucceeded: false };
const succeeded = { paymentSucceeded: true };

describe('receiptsDue', () => {
  it('a payment that became paid is due its receipt, for the booking total', () => {
    const before = snapshot();
    const after = snapshot({ status: PaymentStatus.PAID, fee: 317 });

    expect(receiptsDue(before, after, succeeded)).toEqual([{ fact: 'payment:pay_1', kind: 'payment', amount: 20000 }]);
  });

  it('a payment already paid is due nothing more: its word again changes nothing', () => {
    const paid = snapshot({ status: PaymentStatus.PAID, fee: 317 });

    expect(receiptsDue(paid, paid, succeeded)).toEqual([]);
  });

  it('a payment taken after its booking lapsed is due its receipt, since the money was taken', () => {
    const lapsed = snapshot({ status: PaymentStatus.LAPSED });

    expect(receiptsDue(lapsed, lapsed, succeeded)).toEqual([{ fact: 'payment:pay_1', kind: 'payment', amount: 20000 }]);
    expect(receiptsDue(lapsed, lapsed, notSucceeded)).toEqual([]);
  });

  it('a refund that became refunded is due its receipt, for the refund amount', () => {
    const before = snapshot({ status: PaymentStatus.PAID, refunds: [refund(RefundState.PENDING)] });
    const after = snapshot({ status: PaymentStatus.PAID, refunds: [refund(RefundState.REFUNDED)] });

    expect(receiptsDue(before, after, notSucceeded)).toEqual([{ fact: 'refund:re_1', kind: 'refund', amount: 5000 }]);
  });

  it('a word that changed nothing makes nothing due', () => {
    const before = snapshot({ status: PaymentStatus.PAID, refunds: [refund(RefundState.REFUNDED)] });

    expect(receiptsDue(before, before, notSucceeded)).toEqual([]);
  });
});
