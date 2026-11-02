import { IResult } from '@Architecture/Domain';

import { PayoutAccount } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccount';

/** The payout accounts as the write side needs them, loaded at the version they were stored at (ADR 8). */
export interface IPayoutAccounts {
  load(hostId: string): Promise<PayoutAccount | null>;
  /** The account the provider knows by this id, or by the reference OpenStay gave it (the host's id). */
  findByProvider(ids: { providerAccountId?: string; reference?: string }): Promise<PayoutAccount | null>;
  save(account: PayoutAccount): Promise<IResult<unknown>>;
}
