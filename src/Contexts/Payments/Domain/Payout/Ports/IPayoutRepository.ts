import { IResult } from '@Architecture/Domain';

import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';

/**
 * The payouts as aggregates, loaded and saved whole. A booking has one payout, which storage keeps as well: a second `save` of a new
 * payout for the same booking fails. `findByProviderPayoutId` finds the payout a provider's event is about; `findOwed` finds those
 * the sweep asks the provider for, the oldest first (ADR 37).
 */
export interface IPayoutRepository {
  findByProviderPayoutId(providerPayoutId: string): Promise<Payout | null>;
  /** The payouts owed and not yet asked of the provider, oldest first: at most `limit` of them. */
  findOwed(limit: number): Promise<Payout[]>;
  save(payout: Payout): Promise<IResult<undefined>>;
}
