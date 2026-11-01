/**
 * Whether an account is a host: a fact Accounts owns, asked through a port Booking owns. The adapter over Accounts'
 * read model sits in Booking's Infrastructure (docs/adr/0022-the-host-dashboard.md).
 */
export interface IHosts {
  isHost(accountId: string): Promise<boolean>;
}
