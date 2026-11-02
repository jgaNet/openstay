import { Id, IResult } from '@Architecture/Domain';

import { PayoutAccount } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccount';

/**
 * Loads and saves payout accounts. A host has at most one: a second one for the same host is a concurrency conflict, so
 * that of two openings only the first is stored and the other, re-run, finds it.
 */
export interface IPayoutAccountRepository {
  findById(id: Id): Promise<PayoutAccount | undefined>;
  /** The account of this host, or undefined when they have none. */
  findByHost(hostId: string): Promise<PayoutAccount | undefined>;
  /** The account the provider knows under this id, or undefined. */
  findByProviderAccount(providerAccountId: string): Promise<PayoutAccount | undefined>;
  /** Stores the account: added at its first save, then changed at the version + 1. A stale version is a ConcurrencyConflict. */
  save(account: PayoutAccount): Promise<IResult<unknown>>;
}
