import { OrganisationPermission } from '@Contexts/Accounts/Domain/Organisation/Permission';

/** A member of an organisation as its owner and its members read it: the account, its email and its permission. */
export interface OrganisationMemberView {
  accountId: string;
  email: string;
  role: OrganisationPermission;
}

/** An organisation as its owner and its members read it: its name, its owner, the listings it holds and its members. */
export interface OrganisationView {
  id: string;
  name: string;
  ownerId: string;
  /** The listings the organisation holds, in the order they were moved into it. */
  listingIds: string[];
  /** The members, in the order they were brought in. The owner is not one of them. */
  members: OrganisationMemberView[];
}
