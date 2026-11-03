import { ReceiptReadModel } from '@Contexts/Payments/Application/ReadModel/ReceiptReadModel';

/** The receipts a traveller's screen shows: never an aggregate, and never a receipt of another payer. */
export interface IReceiptQueries {
  /** The receipts of a payer, the most recent first. */
  listForPayer(payerId: string): Promise<ReceiptReadModel[]>;
}
