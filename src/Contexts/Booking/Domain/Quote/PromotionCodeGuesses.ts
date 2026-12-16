/**
 * A promotion code is a secret the traveller types, and a quote (or a price) refused for a code the listing does not have says
 * the code is wrong: without a bound, codes are guessed by asking again and again. So, at one listing and on one day (UTC), a
 * signed-in traveller may give `WRONG_CODES_A_DAY` wrong codes, and every caller not signed in together `WRONG_CODES_A_DAY_UNSIGNED`;
 * past that, a code is not tried until the next day — refused with `TooManyPromotionCodeTries`, whether it is right or not, so
 * that the answer says nothing about it. A stay asked without a code is never held back. A signed-in traveller's tries are
 * theirs alone: a stranger guessing without signing in uses up the unsigned tries, never theirs. (ADR 156.)
 */
export const WRONG_CODES_A_DAY = 10;
export const WRONG_CODES_A_DAY_UNSIGNED = 30;

/** Whose wrong codes are counted together, at which listing and on which day. */
export interface PromotionCodeGuesser {
  listingId: string;
  /** The signed-in caller's account, or null for every caller not signed in. */
  by: string | null;
  /** The day the codes were tried, YYYY-MM-DD in UTC, from the application's clock. */
  day: string;
}

export function guesserOf(listingId: string, by: string | null, at: Date): PromotionCodeGuesser {
  return { listingId, by, day: at.toISOString().slice(0, 10) };
}

/** Whether a code may still be tried by this guesser, who has given `wrongSoFar` wrong codes today. */
export function mayTryPromotionCode(guesser: PromotionCodeGuesser, wrongSoFar: number): boolean {
  return wrongSoFar < (guesser.by === null ? WRONG_CODES_A_DAY_UNSIGNED : WRONG_CODES_A_DAY);
}
