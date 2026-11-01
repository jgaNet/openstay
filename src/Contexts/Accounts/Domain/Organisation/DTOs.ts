import { OrganisationPermission } from '@Contexts/Accounts/Domain/Organisation/Permission';

/** A member of an organisation as it is stored: the account, and what it may do on the organisation's listings. */
export interface OrganisationMemberSnapshot {
  accountId: string;
  permission: OrganisationPermission;
}

/** What an organisation is when it is stored: its fields as plain values, and the version it was read at. */
export interface OrganisationSnapshot {
  id: string;
  name: string;
  ownerId: string;
  createdAt: string;
  /** The listings this organisation holds, in the order they were attached. */
  listingIds: string[];
  /** The members, in the order they were brought in. The owner is never one of them. */
  members: OrganisationMemberSnapshot[];
  version: number;
}
