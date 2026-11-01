import { OrganisationAccess } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/**
 * What Accounts says about an account and an organisation: whether it owns it, what it may do on its listings as a member,
 * and which organisations it belongs to. Listings asks it in its own words, through this port, answered by an adapter over
 * Accounts' read model; the rules are read when a command or a query runs, never cached
 * (docs/adr/0024-organisations-and-the-listings-they-hold.md, docs/adr/0025-collaborators-and-permissions.md).
 */
export interface ICollaborators {
  ownsOrganisation(accountId: string, organisationId: string): Promise<boolean>;
  /** The access the account holds in the organisation: manager or viewer, or undefined when it is not a member (the owner is not one). */
  accessIn(accountId: string, organisationId: string): Promise<OrganisationAccess | undefined>;
  /** The organisations the account is a member of, whatever its access, by organisation id. */
  organisationsOf(accountId: string): Promise<string[]>;
}
