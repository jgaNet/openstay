import { OrganisationRecord, MemberView } from '@Contexts/Accounts/Domain/Organisation/OrganisationReadModels';
import { Permission } from '@Contexts/Accounts/Domain/Organisation/Permission';

/**
 * The organisations as read models, for the screens and for the other contexts that ask Accounts what an account may do in
 * one (Listings and Booking, through Collaborators). Never an aggregate. It lives in the Domain, where another context's
 * Infrastructure may read it (ADR 3).
 */
export interface IOrganisationQueries {
  /** The organisation with this id, or null when there is none. */
  findRecord(id: string): Promise<OrganisationRecord | null>;
  /** The organisations an account owns, the most recently created first. */
  findRecordsOwnedBy(ownerId: string): Promise<OrganisationRecord[]>;
  /** The members of an organisation, with their emails, in the order they were brought in. */
  findMembers(organisationId: string): Promise<MemberView[]>;
  /** The permission an account holds in an organisation as a member, or null when it is no member (the owner is none). */
  findPermission(organisationId: string, accountId: string): Promise<Permission | null>;
  /** The ids of the organisations an account is a member of, the most recently created first. */
  findIdsWhereMember(accountId: string): Promise<string[]>;
}
