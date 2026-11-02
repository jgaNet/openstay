import { ReceiptView } from '@Contexts/Payments/Application/ReadModel/ReceiptView';

/** What Payments reads of receipts, answered from committed rows. Read models only. */
export interface IReceiptQueries {
  /** The receipts of this traveller, the most recent first. */
  ofTraveller(travellerId: string): Promise<ReceiptView[]>;
}
