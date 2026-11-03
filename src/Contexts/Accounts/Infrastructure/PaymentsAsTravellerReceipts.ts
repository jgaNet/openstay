import { ITravellerReceipts } from '@Contexts/Accounts/Application/Ports/ITravellerReceipts';
import { IReceiptRecords } from '@Contexts/Payments/Domain/Receipt/Ports/IReceiptRecords';

/** A traveller's receipts, answered by Payments' read port: Accounts keeps none of them (ADR 53). */
export class PaymentsAsTravellerReceipts implements ITravellerReceipts {
  constructor(private records: IReceiptRecords) {}

  receiptsOf(accountId: string) {
    return this.records.listForPayer(accountId);
  }
}
