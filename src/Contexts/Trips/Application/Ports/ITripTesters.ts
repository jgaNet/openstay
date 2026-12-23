/**
 * Whether an account is a test account (ADR 212, ADR 230): only a test account reads a trip's « now » on a day of its choosing. Trips
 * owns the question; Accounts keeps the mark, and the answer comes from an adapter over its read model.
 */
export interface ITripTesters {
  isTester(accountId: string): Promise<boolean>;
}
