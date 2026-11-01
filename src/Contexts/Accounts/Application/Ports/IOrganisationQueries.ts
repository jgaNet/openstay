import { OrganisationReadModel } from '@Contexts/Accounts/Application/ReadModel/OrganisationReadModel';

/** The organisations as the read side shows them: what an owner's screen needs, never an aggregate. */
export interface IOrganisationQueries {
  findById(organisationId: string): Promise<OrganisationReadModel | null>;
  /** The organisations an account owns, the most recently created first. */
  findOwnedBy(ownerId: string): Promise<OrganisationReadModel[]>;
}
