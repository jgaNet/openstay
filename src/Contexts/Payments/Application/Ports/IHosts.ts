/**
 * Whether an account is a host: a fact Accounts owns, asked through a port Payments owns. The adapter over Accounts'
 * read model sits in Payments' Infrastructure.
 */
export interface IHosts {
  isHost(accountId: string): Promise<boolean>;
}
