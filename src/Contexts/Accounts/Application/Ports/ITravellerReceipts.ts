import { TravellerReceipt } from '@Contexts/Accounts/Application/ReadModel/TravellerExport';

/** What the export reads of an account's receipts, asked of Payments through a port Accounts owns (docs/adr/0050-the-traveller-export.md). */
export interface ITravellerReceipts {
  /** The receipts of this account's money movements, the most recent first. */
  ofTraveller(accountId: string): Promise<TravellerReceipt[]>;
}
