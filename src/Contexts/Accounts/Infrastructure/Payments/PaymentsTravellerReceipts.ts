import { ITravellerReceipts } from '@Contexts/Accounts/Application/Ports/ITravellerReceipts';
import { TravellerReceipt } from '@Contexts/Accounts/Application/ReadModel/TravellerExport';
import { ITravellerReceiptQueries } from '@Contexts/Payments/Domain/Receipt/Ports/ITravellerReceiptQueries';

/** Answers the export's TravellerReceipts port from Payments' read side, copying each receipt into Accounts' words (docs/adr/0050-the-traveller-export.md). */
export class PaymentsTravellerReceipts implements ITravellerReceipts {
  constructor(private readonly receipts: ITravellerReceiptQueries) {}

  async ofTraveller(accountId: string): Promise<TravellerReceipt[]> {
    return (await this.receipts.ofTraveller(accountId)).map(receipt => ({
      number: receipt.number,
      kind: receipt.kind,
      bookingId: receipt.bookingId,
      amount: receipt.amount,
      at: receipt.at,
    }));
  }
}
