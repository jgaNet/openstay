/**
 * One movement of money as one side of a reconciliation says it: its type (`charge`, `fee`, `refund`, `payout`, `dispute`), the reference
 * it is for (a booking's id), and its amount in cents, money in positive and money out negative, as the provider signs it (ADR 41).
 */
export interface Movement {
  type: string;
  reference: string;
  amount: number;
}

/** A movement the two sides disagree on: a side that has none answers null for its amount. */
export interface Mismatch {
  type: string;
  reference: string;
  provider: number | null;
  openstay: number | null;
}

export interface Comparison {
  matched: number;
  mismatches: Mismatch[];
}

/**
 * Compares the provider's movements with OpenStay's, by pair: movements of one type and one reference are added up on each side, and a
 * pair agrees when both sides add up to the same amount (ADR 41). A pair one side lacks, or whose amounts differ, is a mismatch. The
 * mismatches are ordered by type, then by reference, so that the same two sides always give the same answer.
 */
export function compareMovements(provider: Movement[], openstay: Movement[]): Comparison {
  const providerTotals = totalsOf(provider);
  const openstayTotals = totalsOf(openstay);
  const keys = [...new Set([...providerTotals.keys(), ...openstayTotals.keys()])];

  let matched = 0;
  const mismatches: Mismatch[] = [];
  for (const key of keys) {
    const { type, reference } = parse(key);
    const providerAmount = providerTotals.get(key) ?? null;
    const openstayAmount = openstayTotals.get(key) ?? null;
    if (providerAmount !== null && openstayAmount !== null && providerAmount === openstayAmount) {
      matched += 1;
    } else {
      mismatches.push({ type, reference, provider: providerAmount, openstay: openstayAmount });
    }
  }

  mismatches.sort((a, b) => a.type.localeCompare(b.type) || a.reference.localeCompare(b.reference));
  return { matched, mismatches };
}

/** The sum of each pair's movements, by a key that holds the type and the reference apart. */
function totalsOf(movements: Movement[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const movement of movements) {
    const key = keyOf(movement.type, movement.reference);
    totals.set(key, (totals.get(key) ?? 0) + movement.amount);
  }
  return totals;
}

function keyOf(type: string, reference: string): string {
  return JSON.stringify([type, reference]);
}

function parse(key: string): { type: string; reference: string } {
  const [type, reference] = JSON.parse(key) as [string, string];
  return { type, reference };
}
