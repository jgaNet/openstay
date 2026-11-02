/**
 * One kind of movement of money on a day, for one reference (the booking it was for), summed: the provider's transactions and
 * OpenStay's ledger both come to this shape. Money in is positive, money out negative, as the provider signs it.
 */
export interface Movement {
  type: string;
  reference: string;
  /** In cents. */
  amount: number;
}

/** A movement the two sides do not agree on: the amount each side has, `null` where it has none. */
export interface Mismatch {
  type: string;
  reference: string;
  provider: number | null;
  openstay: number | null;
}

/** How the two sides compare: the pairs that agree, and every pair that does not. */
export interface Comparison {
  matched: number;
  mismatches: Mismatch[];
}

/** The key of a pair: its type and its reference, written so that no two pairs share one. */
const keyOf = (type: string, reference: string): string => JSON.stringify([type, reference]);

/** The amounts of each pair, summed over the movements of the side that has it. */
function sumsOf(movements: Movement[]): Map<string, { type: string; reference: string; amount: number }> {
  const sums = new Map<string, { type: string; reference: string; amount: number }>();
  for (const { type, reference, amount } of movements) {
    const key = keyOf(type, reference);
    const sum = sums.get(key);
    if (sum) sum.amount += amount;
    else sums.set(key, { type, reference, amount });
  }
  return sums;
}

/**
 * Compares what the provider says moved with what OpenStay recorded moving, by pair: a pair is a type and a reference, and its
 * amounts are added up on each side. A pair both sides have, with the same amount, is matched; any other pair is a mismatch, with
 * the amount of each side (null where it has none). Mismatches come oldest type first, then by reference, so a day always reads alike.
 */
export function compare(provider: Movement[], openstay: Movement[]): Comparison {
  const fromProvider = sumsOf(provider);
  const fromOpenStay = sumsOf(openstay);
  const keys = new Set([...fromProvider.keys(), ...fromOpenStay.keys()]);

  let matched = 0;
  const mismatches: Mismatch[] = [];
  for (const key of keys) {
    const theirs = fromProvider.get(key);
    const ours = fromOpenStay.get(key);
    if (theirs && ours && theirs.amount === ours.amount) {
      matched++;
      continue;
    }
    const { type, reference } = (theirs ?? ours)!;
    mismatches.push({
      type,
      reference,
      provider: theirs ? theirs.amount : null,
      openstay: ours ? ours.amount : null,
    });
  }

  mismatches.sort((a, b) =>
    a.type === b.type ? (a.reference < b.reference ? -1 : a.reference > b.reference ? 1 : 0) : a.type < b.type ? -1 : 1,
  );
  return { matched, mismatches };
}
