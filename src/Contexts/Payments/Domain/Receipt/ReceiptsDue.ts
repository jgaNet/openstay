import { PaymentSnapshot, PaymentStatus, RefundState } from '@Contexts/Payments/Domain/Payment/Payment';
import { ReceiptKind } from '@Contexts/Payments/Domain/Receipt/Receipt';

/** A receipt a provider's word makes due: the provider's fact it is for, its kind and the amount in cents. */
export interface ReceiptDue {
  fact: string;
  kind: ReceiptKind;
  amount: number;
}

/**
 * The receipts a provider's word makes due, read from the payment before and after the word was applied. A payment that became paid
 * is due a payment receipt, and so is a payment the provider took after its booking lapsed (`paymentSucceeded`, the word named the
 * payment; the money was taken, and is owed back). A refund that became refunded is due a refund receipt. A word that changed nothing
 * makes nothing due, so a refund the provider names that no refund matches receives no receipt.
 */
export function receiptsDue(
  before: PaymentSnapshot,
  after: PaymentSnapshot,
  { paymentSucceeded }: { paymentSucceeded: boolean },
): ReceiptDue[] {
  const due: ReceiptDue[] = [];

  const becamePaid = before.status !== PaymentStatus.PAID && after.status === PaymentStatus.PAID;
  const takenAfterLapse = paymentSucceeded && before.status === PaymentStatus.LAPSED;
  if (after.providerPaymentId !== null && (becamePaid || takenAfterLapse)) {
    due.push({ fact: `payment:${after.providerPaymentId}`, kind: 'payment', amount: after.amount });
  }

  for (const refund of after.refunds) {
    const was = before.refunds.find(each => each.id === refund.id);
    if (
      refund.state === RefundState.REFUNDED &&
      was?.state !== RefundState.REFUNDED &&
      refund.providerRefundId !== null
    ) {
      due.push({ fact: `refund:${refund.providerRefundId}`, kind: 'refund', amount: refund.amount });
    }
  }

  return due;
}
