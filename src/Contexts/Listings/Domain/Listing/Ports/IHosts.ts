/**
 * Listings' question to Accounts, in Listings' words (owned port, ADR 3): is this account a host?
 * The roles stay Accounts' business; an adapter over its read model answers.
 */
export interface IHosts {
  /** True when the account exists and is a host. */
  isHost(accountId: string): Promise<boolean>;
}
