import { ReceiptView } from '@Contexts/Payments/Domain/Receipt/ReceiptReadModels';

/** The receipts as read models, for a traveller's list. Never an aggregate. */
export interface IReceiptQueries {
  /** The traveller's receipts, the most recent first: the highest number is the most recent, as numbers follow the successes. */
  findViewsByTraveller(travellerId: string): Promise<ReceiptView[]>;
}
