import { IResult } from '@Architecture/Domain';

import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';

/**
 * The payouts as aggregates, loaded and saved whole. A booking has at most one payout that is not failed, which storage keeps as well:
 * a second `save` of a live payout for the same booking fails (ADR 38). `findByProviderPayoutId` finds the payout a provider's event is
 * about; `findOwed` finds those the sweep asks the provider for, the oldest first (ADR 37); `countFailedByBooking` answers how many of a
 * booking's payouts failed, which numbers the next one (ADR 38).
 */
export interface IPayoutRepository {
  findByProviderPayoutId(providerPayoutId: string): Promise<Payout | null>;
  /** The payouts owed and not yet asked of the provider, oldest first: at most `limit` of them. */
  findOwed(limit: number): Promise<Payout[]>;
  /** How many of the booking's payouts the provider said failed. */
  countFailedByBooking(bookingId: string): Promise<number>;
  save(payout: Payout): Promise<IResult<undefined>>;
}
