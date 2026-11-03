/** A receipt of a traveller's money movement: its number, its kind, the booking it is for, its amount in cents and when it was issued. */
export interface ReceiptRecord {
  number: number;
  kind: 'payment' | 'refund';
  bookingId: string;
  amount: number;
  at: string;
}

/**
 * What Payments tells of one traveller's receipts, for that traveller's export (docs/adr/0050-the-traveller-export.md). It
 * lives in Payments' Domain so that Accounts, which assembles the export, can import it; the adapter over the receipts'
 * read model sits in Accounts' Infrastructure. Read models only.
 */
export interface ITravellerReceiptQueries {
  /** The receipts of this traveller, the most recent first. */
  ofTraveller(travellerId: string): Promise<ReceiptRecord[]>;
}
