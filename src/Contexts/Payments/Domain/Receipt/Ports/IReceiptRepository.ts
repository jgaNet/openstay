import { IResult } from '@Architecture/Domain';

import { Receipt } from '@Contexts/Payments/Domain/Receipt/Receipt';

/** Receipts are written once, in the transaction that numbers them, and answer whether a provider's fact already has one. */
export interface IReceiptRepository {
  /** Whether a receipt was already issued for this provider's fact: a fact is numbered once. */
  hasFact(fact: string): Promise<boolean>;
  save(receipt: Receipt): Promise<IResult<unknown>>;
}
