import { IResult } from '@Architecture/Domain';

import { PayoutAccount } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccount';

/**
 * The payout accounts as aggregates: loaded and saved whole. `findByHost` answers the one fact about the collection the
 * rule of one account per host needs; `findByProviderAccountId` finds the account a provider's event is about.
 */
export interface IPayoutAccountRepository {
  findByHost(hostId: string): Promise<PayoutAccount | null>;
  findByProviderAccountId(providerAccountId: string): Promise<PayoutAccount | null>;
  save(account: PayoutAccount): Promise<IResult<undefined>>;
}
