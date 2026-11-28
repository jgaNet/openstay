/** A receipt of the traveller: of a payment or of a refund, in cents. */
export interface ExportedReceipt {
  number: number;
  kind: string;
  bookingId: string;
  amount: number;
  at: string;
}

/**
 * The receipts of a traveller, the most recent first: a fact of Payments, asked by Accounts through a port Accounts
 * owns, and answered by an adapter over Payments' read model.
 */
export interface ITravellerReceipts {
  receiptsOf(travellerId: string): Promise<ExportedReceipt[]>;
}
