import { IReceiptQueries } from '@Contexts/Payments/Domain/Receipt/Ports/IReceiptQueries';
import { ExportedReceipt, ITravellerReceipts } from '@Contexts/Accounts/Application/Ports/ITravellerReceipts';

/** Answers a traveller's receipts from Payments' read model. Accounts owns the question. */
export class ReceiptsOfTravellers implements ITravellerReceipts {
  constructor(private readonly receipts: IReceiptQueries) {}

  receiptsOf(travellerId: string): Promise<ExportedReceipt[]> {
    return this.receipts.findViewsByTraveller(travellerId);
  }
}
