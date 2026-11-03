import { DomainEvent } from '@Architecture/Domain';

import type { ReceiptKind } from '@Contexts/Payments/Domain/Receipt/Receipt';

/**
 * A receipt was issued for a movement of money the provider confirmed: a payment that succeeded or a refund that succeeded (feature 46).
 * `number` is the receipt's number across OpenStay, with no gap and no number given twice; `amount` is in cents and always positive.
 */
export interface ReceiptIssuedPayload {
  receiptId: string;
  number: number;
  kind: ReceiptKind;
  bookingId: string;
  payerId: string;
  amount: number;
}

export class ReceiptIssuedEvent extends DomainEvent<ReceiptIssuedPayload> {}
