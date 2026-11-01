/**
 * Whether an account is a host: a fact Accounts owns, asked through a port Listings owns. The adapter
 * over Accounts' read model sits in Listings' Infrastructure, so this context never imports Accounts'
 * application (docs/adr/0002-one-database-for-the-application.md).
 */
export interface IHosts {
  isHost(accountId: string): Promise<boolean>;
}
