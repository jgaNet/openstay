/**
 * Whether an account is a host: the one fact about people Payments needs for a payout account. Accounts owns the
 * roles; Payments asks in its own words, through this port, and an adapter answers it from Accounts' read port.
 */
export interface IHosts {
  isHost(accountId: string): Promise<boolean>;
}
