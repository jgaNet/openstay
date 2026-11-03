/** A receipt as a traveller's own export reads it (ADR 53): its number, its kind, its booking, the amount in cents and when it was confirmed. */
export interface ReceiptRecord {
  number: number;
  kind: 'payment' | 'refund';
  bookingId: string;
  amount: number;
  at: string;
}

/**
 * Payments' answer to the other contexts about a traveller's receipts (ADR 53): Accounts asks it, through a port of its own, to build a
 * traveller's export. The receipts of one payer only, the most recent first.
 */
export interface IReceiptRecords {
  listForPayer(payerId: string): Promise<ReceiptRecord[]>;
}
