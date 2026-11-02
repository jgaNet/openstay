/**
 * Whether an account owns an organisation: the one fact Listings needs about an organisation, and Accounts' business.
 * Listings owns the question, and the answer comes from an adapter over Accounts' read model (ADR 26), as `IHosts` does (ADR 3).
 */
export interface ICollaborators {
  ownsOrganisation(accountId: string, organisationId: string): Promise<boolean>;
}
