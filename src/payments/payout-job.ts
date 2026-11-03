import type { DayOfWeek } from '../listings/arrival-days';
import type { PaymentProvider } from './payment-provider';
import { ProviderError } from './payment-provider';
import { utcWeekday } from './payout-schedule';
import type { PayoutLine, PayoutStore, RequestedPayout } from './payout-store';
import type { RefundStore } from './refund-store';

/** A host's bookings due for payout, with the schedule they are paid on. */
interface HostDue {
  readonly hostId: string;
  readonly accountId: string;
  readonly schedule: 'daily' | 'weekly';
  readonly weekday: DayOfWeek | null;
  readonly lines: PayoutLine[];
}

/** The UTC day `now` is on, as `YYYY-MM-DD`, the form a booking's check-in is kept in. */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** Whether the check-in date `checkIn` has begun by `now`: its day, in UTC, is today or earlier. */
export function checkInBegun(checkIn: string, now: Date): boolean {
  return checkIn <= utcDay(now);
}

/**
 * Asks the provider to open a kept payout, with the key it was kept with. The provider's answer is kept as its provider id
 * and amount. A refusal, or no answer in time, leaves it kept, to be asked again with the same key on the next run.
 */
async function askProvider(payouts: PayoutStore, provider: PaymentProvider, requested: RequestedPayout): Promise<void> {
  try {
    const opened = await provider.payout(requested.accountId, requested.amount, requested.reference, requested.key);
    await payouts.opened(requested.id, opened.id, opened.amount);
  } catch (error) {
    if (!(error instanceof ProviderError)) {
      throw error;
    }
  }
}

/**
 * Asks again the payouts kept but not opened by the provider, with the key they were kept with. What each booking pays is
 * worked out again first, as refunds may have settled since: a booking with a refund unsettled, or a dispute open, waits, and
 * the payout is not asked while any of its bookings waits. A booking whose dispute is lost, or whose refunds leave nothing due,
 * pays nothing, and a payout of nothing is not asked.
 */
async function askAgain(payouts: PayoutStore, refunds: RefundStore, provider: PaymentProvider): Promise<void> {
  for (const kept of await payouts.unanswered()) {
    const lines: PayoutLine[] = [];
    let waiting = false;
    for (const bookingId of kept.bookingIds) {
      const facts = await payouts.bookingFacts(bookingId);
      if (facts.disputeOpen || (await refunds.isUnsettled(bookingId))) {
        waiting = true;
        break;
      }
      const refunded = (await refunds.totals(bookingId)).refunded;
      const due = facts.disputeLost ? 0 : facts.total - facts.fee - refunded;
      lines.push({ bookingId, amount: Math.max(due, 0) });
    }
    if (waiting) {
      continue;
    }
    await payouts.reprice(kept.id, lines);
    const amount = lines.reduce((sum, line) => sum + line.amount, 0);
    if (amount > 0) {
      await askProvider(payouts, provider, { ...kept, amount });
    }
  }
}

/**
 * Asks the provider to pay each host what their paid bookings earned them, once the booking's check-in date has begun in
 * UTC. What is due is the booking's total, less the provider's fee for its payment, less what was refunded of it. A
 * booking is held while a refund of it is still to settle (see the refund store), so that what is refunded is known, and
 * while a dispute of it is open or lost (see the payout store), and a booking whose due amount is nothing is not paid.
 *
 * A host paid `daily` gets each due booking as a payout of its own, referenced by the booking. A host paid `weekly` gets, on
 * the weekday of their schedule (in UTC), everything due to them in one payout, referenced by its own id, which lists the
 * bookings it pays; and nothing on the other days. A payout is kept before the provider is asked for it, so that a crash, or
 * a refusal, leaves it to ask again with the same key, and never a second one. A booking with a payout kept or paid is not
 * due again, so changing a host's schedule pays each booking once, and misses none. A payout that failed is owed again, and
 * asked with a key of its own.
 */
export async function payOwedHosts(
  payouts: PayoutStore,
  refunds: RefundStore,
  provider: PaymentProvider,
  now: Date = new Date(),
): Promise<void> {
  // The payouts kept before, not yet opened, are asked again first, whatever the schedule of their host now is.
  await askAgain(payouts, refunds, provider);

  const weekday = utcWeekday(now);
  const at = now.toISOString();
  // What each host is owed, in the order of the candidates: its schedule, and the bookings due to it with what each pays.
  const hosts = new Map<string, HostDue>();
  for (const candidate of await payouts.candidates()) {
    if (!checkInBegun(candidate.checkIn, now) || (await refunds.isUnsettled(candidate.bookingId))) {
      continue;
    }
    const refunded = (await refunds.totals(candidate.bookingId)).refunded;
    const due = candidate.total - candidate.fee - refunded;
    if (due <= 0) {
      continue;
    }
    let host = hosts.get(candidate.hostId);
    if (host === undefined) {
      host = {
        hostId: candidate.hostId,
        accountId: candidate.accountId,
        schedule: candidate.schedule,
        weekday: candidate.weekday,
        lines: [],
      };
      hosts.set(candidate.hostId, host);
    }
    host.lines.push({ bookingId: candidate.bookingId, amount: due });
  }

  for (const host of hosts.values()) {
    if (host.schedule === 'daily') {
      for (const line of host.lines) {
        const requested = await payouts.keep(host.hostId, host.accountId, [line], at);
        await askProvider(payouts, provider, requested);
      }
    } else if (host.weekday === weekday) {
      const requested = await payouts.keep(host.hostId, host.accountId, host.lines, at);
      await askProvider(payouts, provider, requested);
    }
  }
}
