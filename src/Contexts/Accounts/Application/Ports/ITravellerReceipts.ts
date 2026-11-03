import { TravellerReceipt } from '@Contexts/Accounts/Application/ReadModel/TravellerExport';

/** A traveller's receipts, as Payments says them, answered by an adapter over Payments' read port (ADR 53). */
export interface ITravellerReceipts {
  receiptsOf(accountId: string): Promise<TravellerReceipt[]>;
}
