import { Permission } from './Permission';

/** An organisation as a screen reads it: its name and its owner. */
export interface OrganisationRecord {
  id: string;
  name: string;
  ownerId: string;
}

/** A member as its organisation's owner and members read it: the account, its email, and what it may do. */
export interface MemberView {
  accountId: string;
  email: string;
  role: Permission;
}

/**
 * An organisation as its owner or one of its members reads it: its record, the listings it holds, in the order they were
 * created, and its members, in the order they were brought in.
 */
export interface OrganisationView extends OrganisationRecord {
  listingIds: string[];
  members: MemberView[];
}
