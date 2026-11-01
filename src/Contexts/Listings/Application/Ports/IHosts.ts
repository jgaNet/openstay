/**
 * Whether an account is a host: the one fact about people Listings needs. Accounts owns the roles; Listings asks
 * in its own words, through this port, and an adapter answers it from Accounts' read port (ADR 3).
 */
export interface IHosts {
  isHost(accountId: string): Promise<boolean>;
}
