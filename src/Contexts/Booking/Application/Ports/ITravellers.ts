/**
 * Whether an account is a traveller: the one fact a quote needs about the person who asks, and Accounts' business.
 * Booking owns the question; the answer comes from an adapter over Accounts' read model (ADR 6).
 */
export interface ITravellers {
  isTraveller(accountId: string): Promise<boolean>;
}
