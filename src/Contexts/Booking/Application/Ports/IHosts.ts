/**
 * Whether an account is a host: the one fact about people a host's dashboard needs. Accounts owns the roles; Booking asks in
 * its own words, through this port, and an adapter answers it from Accounts' read port (ADR 25, as ADR 6 for travellers).
 */
export interface IHosts {
  isHost(accountId: string): Promise<boolean>;
}
