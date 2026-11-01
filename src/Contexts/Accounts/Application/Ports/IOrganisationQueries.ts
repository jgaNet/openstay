import { OrganisationView } from '@Contexts/Accounts/Application/ReadModel/OrganisationView';

/** What a screen reads of organisations. Read models only: never an aggregate. */
export interface IOrganisationQueries {
  /** The organisation with this id, or undefined when there is none. */
  findView(id: string): Promise<OrganisationView | undefined>;
  /** Every organisation the owner created, the most recently created first. */
  ownedBy(ownerId: string): Promise<OrganisationView[]>;
}
