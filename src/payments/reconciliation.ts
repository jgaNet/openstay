import type { Movement } from './statement';
import { TRANSACTION_TYPES, type ProviderTransaction, type TransactionType } from './payment-provider';

/** A movement the provider and OpenStay disagree on: its amount on each side, `null` on a side that has none. */
export interface Mismatch {
  readonly type: TransactionType;
  readonly reference: string;
  readonly provider: number | null;
  readonly openstay: number | null;
}

/** The result of comparing a day: how many movements agree, and every one that does not. */
export interface Reconciliation {
  readonly matched: number;
  readonly mismatches: readonly Mismatch[];
}

/** The amount of each side of one `type` and `reference`: the sum of its transactions, `null` when a side has none. */
interface Pair {
  provider: number | null;
  openstay: number | null;
}

/**
 * Compares the provider's transactions of a day with OpenStay's movements of it. Movements are paired by `type` and
 * `reference`; the amounts of each side are added up, signed as the provider signs them, so a pair matches when the sums are
 * equal. A movement only one side has is a mismatch with the other side `null`. The mismatches are ordered by reference, then
 * by type.
 */
export function reconcile(provider: readonly ProviderTransaction[], openstay: readonly Movement[]): Reconciliation {
  const pairs = new Map<string, { type: TransactionType; reference: string } & Pair>();
  const pairOf = (type: TransactionType, reference: string): Pair => {
    const key = `${type}\u0000${reference}`;
    let pair = pairs.get(key);
    if (pair === undefined) {
      pair = { type, reference, provider: null, openstay: null };
      pairs.set(key, pair);
    }
    return pair;
  };
  for (const transaction of provider) {
    const pair = pairOf(transaction.type, transaction.reference);
    pair.provider = (pair.provider ?? 0) + transaction.amount;
  }
  for (const movement of openstay) {
    const pair = pairOf(movement.type, movement.bookingId);
    pair.openstay = (pair.openstay ?? 0) + movement.amount;
  }

  let matched = 0;
  const mismatches: Mismatch[] = [];
  for (const { type, reference, provider: onProvider, openstay: onOpenStay } of pairs.values()) {
    if (onProvider !== null && onProvider === onOpenStay) {
      matched += 1;
    } else {
      mismatches.push({ type, reference, provider: onProvider, openstay: onOpenStay });
    }
  }
  mismatches.sort(
    (a, b) =>
      (a.reference < b.reference ? -1 : a.reference > b.reference ? 1 : 0) ||
      TRANSACTION_TYPES.indexOf(a.type) - TRANSACTION_TYPES.indexOf(b.type),
  );
  return { matched, mismatches };
}
