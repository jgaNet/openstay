import { OrganisationPermission } from '@Contexts/Accounts/Domain/Organisation/OrganisationPermission';

/** A member of an organisation as its owner and its members read it: the account, its email and its permission (ADR 28). */
export interface OrganisationMemberReadModel {
  accountId: string;
  email: string;
  role: OrganisationPermission;
}

/**
 * An organisation as its owner and its members read it: its name, its owner, the listings it holds in the order they were moved
 * in, and its members (ADR 28).
 */
export interface OrganisationReadModel {
  id: string;
  name: string;
  ownerId: string;
  listingIds: string[];
  members: OrganisationMemberReadModel[];
  createdAt: string;
}
