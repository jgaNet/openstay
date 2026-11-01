/**
 * Whether an account is a traveller: the one fact about people Booking needs to give a quote. Accounts owns the roles;
 * Booking asks in its own words, through this port, and an adapter answers it from Accounts' read port (ADR 6).
 */
export interface ITravellers {
  isTraveller(accountId: string): Promise<boolean>;
}
