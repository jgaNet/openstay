import { IResult } from '@Architecture/Domain';

import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';

/**
 * The payouts as aggregates, loaded and saved whole. A booking has at most one payout that is not failed, which storage keeps as well:
 * a second `save` of a live payout for a booking fails (ADR 38, ADR 49). `findByProviderPayoutId` finds the payout a provider's event is
 * about; `findOwed` finds those the sweep asks the provider for, the oldest first (ADR 37); `findByReference` finds the payouts asked
 * under a reference, the oldest first: the sweep numbers the next one after them, and opens none while one of them is live (ADR 38, ADR 49).
 */
export interface IPayoutRepository {
  findByProviderPayoutId(providerPayoutId: string): Promise<Payout | null>;
  /** The payouts owed and not yet asked of the provider, oldest first: at most `limit` of them. */
  findOwed(limit: number): Promise<Payout[]>;
  /** The payouts asked under the reference, whatever their status, oldest first. */
  findByReference(reference: string): Promise<Payout[]>;
  /** The payouts of a host owed on a day (YYYY-MM-DD), whatever their status: a weekly host's day is one payout, while it is live (ADR 49). */
  findByHostOn(hostId: string, owedOn: string): Promise<Payout[]>;
  /** Whether the booking has a payout that is not failed: owed, asked of the provider or paid (ADR 140). */
  hasLivePayout(bookingId: string): Promise<boolean>;
  /** The booking's payout that is not failed, owed, asked of the provider or paid, or null: what it pays the booking is fixed (ADR 161). */
  findLiveByBooking(bookingId: string): Promise<Payout | null>;
  save(payout: Payout): Promise<IResult<undefined>>;
}
