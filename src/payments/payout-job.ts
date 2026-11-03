import type { PaymentProvider } from './payment-provider';
import { ProviderError } from './payment-provider';
import type { PayoutStore } from './payout-store';
import type { RefundStore } from './refund-store';

/** The UTC day `now` is on, as `YYYY-MM-DD`, the form a booking's check-in is kept in. */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** Whether the check-in date `checkIn` has begun by `now`: its day, in UTC, is today or earlier. */
export function checkInBegun(checkIn: string, now: Date): boolean {
  return checkIn <= utcDay(now);
}

/**
 * Asks the provider to pay each host what their paid bookings earned them, once the booking's check-in date has begun in
 * UTC. What is due is the booking's total, less the provider's fee for its payment, less what was refunded of it. A
 * booking is held while a refund of it is still to settle (see the refund store), so that what is refunded is known, and
 * while a dispute of it is open or lost (see the payout store), and a booking whose due amount is nothing is not paid. The payout is asked for with the booking's id as the reference, and
 * with the key `payout:<booking>`, so the provider opens one payout however many times it is asked, even after a crash
 * before its answer was kept. A payout the provider refuses, such as to an account that is not enabled, is asked again on
 * the next run. A payout that failed is owed again, and asked with a key of its own.
 */
export async function payOwedHosts(
  payouts: PayoutStore,
  refunds: RefundStore,
  provider: PaymentProvider,
  now: Date = new Date(),
): Promise<void> {
  for (const candidate of await payouts.candidates()) {
    if (!checkInBegun(candidate.checkIn, now) || (await refunds.isUnsettled(candidate.bookingId))) {
      continue;
    }
    const refunded = (await refunds.totals(candidate.bookingId)).refunded;
    const due = candidate.total - candidate.fee - refunded;
    if (due <= 0) {
      continue;
    }
    const key =
      candidate.attempts === 0
        ? `payout:${candidate.bookingId}`
        : `payout:${candidate.bookingId}:${candidate.attempts}`;
    try {
      const opened = await provider.payout(candidate.accountId, due, candidate.bookingId, key);
      await payouts.keep({
        id: opened.id,
        bookingId: candidate.bookingId,
        hostId: candidate.hostId,
        accountId: candidate.accountId,
        amount: opened.amount,
        status: 'pending',
        createdAt: now.toISOString(),
      });
    } catch (error) {
      if (!(error instanceof ProviderError)) {
        throw error;
      }
    }
  }
}
