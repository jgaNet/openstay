/**
 * A movement of money as one side of a reconciliation holds it: its type (charge, fee, refund, payout, dispute), the booking it is
 * under (its reference), and the cents, signed as the provider signs them: money in positive, money out negative.
 */
export interface Movement {
  type: string;
  reference: string;
  /** The currency of the amount, ISO 4217: a pair is matched within one currency (ADR 86). */
  currency: string;
  amount: number;
}

/** A pair of movements that the two sides do not agree on. The side that has none is `null`. */
export interface Mismatch {
  type: string;
  reference: string;
  currency: string;
  provider: number | null;
  openstay: number | null;
}

/** A day compared: how many pairs agree, and every pair that does not. */
export interface Reconciliation {
  date: string;
  matched: number;
  mismatches: Mismatch[];
}

/**
 * Compares the provider's movements of a day with Port Ouvert's ledger of the same day (ADR 41). A movement is matched by its type,
 * its reference and its currency (ADR 86): the amounts of each pair are added up on each side, and a pair agrees when the two sums are the same. A pair one
 * side does not have, or whose sums differ, is a mismatch. The mismatches come in order of type, then of reference, then of currency.
 */
export function reconcile(date: string, provider: Movement[], openstay: Movement[]): Reconciliation {
  const pairs = new Map<
    string,
    { type: string; reference: string; currency: string; provider: number | null; openstay: number | null }
  >();
  const add = (side: 'provider' | 'openstay', movement: Movement) => {
    const key = JSON.stringify([movement.type, movement.reference, movement.currency]);
    const pair = pairs.get(key) ?? {
      type: movement.type,
      reference: movement.reference,
      currency: movement.currency,
      provider: null,
      openstay: null,
    };
    pair[side] = (pair[side] ?? 0) + movement.amount;
    pairs.set(key, pair);
  };
  provider.forEach(movement => add('provider', movement));
  openstay.forEach(movement => add('openstay', movement));

  let matched = 0;
  const mismatches: Mismatch[] = [];
  for (const pair of pairs.values()) {
    if (pair.provider !== null && pair.provider === pair.openstay) matched += 1;
    else mismatches.push(pair);
  }
  mismatches.sort(
    (a, b) =>
      a.type.localeCompare(b.type) || a.reference.localeCompare(b.reference) || a.currency.localeCompare(b.currency),
  );

  return { date, matched, mismatches };
}
