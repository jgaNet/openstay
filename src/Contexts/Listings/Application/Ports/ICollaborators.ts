/**
 * Whether an account owns an organisation: a fact Accounts owns, asked through a port Listings owns. The adapter over
 * Accounts' read model sits in Listings' Infrastructure, so this context never imports Accounts' application
 * (docs/adr/0024-organisations-and-the-listings-they-hold.md).
 */
export interface ICollaborators {
  ownsOrganisation(accountId: string, organisationId: string): Promise<boolean>;
}
