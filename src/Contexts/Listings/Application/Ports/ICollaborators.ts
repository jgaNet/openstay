/**
 * Whether an account owns an organisation: the one fact about organisations Listings needs, to decide a move into one. Accounts
 * owns the owners; Listings asks in its own words, through this port, and an adapter answers it from Accounts' owner port (ADR 27).
 */
export interface ICollaborators {
  ownsOrganisation({ accountId, organisationId }: { accountId: string; organisationId: string }): Promise<boolean>;
}
