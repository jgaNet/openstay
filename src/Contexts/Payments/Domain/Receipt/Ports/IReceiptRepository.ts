import { IResult } from '@Architecture/Domain';

import { Receipt } from '@Contexts/Payments/Domain/Receipt/Receipt';

/** Stores the receipts. A receipt is issued once and never changed, so there is no version to check: it is only ever inserted. */
export interface IReceiptRepository {
  save(receipt: Receipt): Promise<IResult<undefined>>;
}
