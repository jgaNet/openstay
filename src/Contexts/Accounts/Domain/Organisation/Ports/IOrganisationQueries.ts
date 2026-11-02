import { OrganisationRecord } from '@Contexts/Accounts/Domain/Organisation/OrganisationReadModels';

/**
 * The organisations as read models, for the screens and for the other contexts that ask Accounts whether an account owns
 * one (Listings, through Collaborators). Never an aggregate. It lives in the Domain, where another context's
 * Infrastructure may read it (ADR 3).
 */
export interface IOrganisationQueries {
  /** The organisation with this id, or null when there is none. */
  findRecord(id: string): Promise<OrganisationRecord | null>;
  /** The organisations an account owns, the most recently created first. */
  findRecordsOwnedBy(ownerId: string): Promise<OrganisationRecord[]>;
}
