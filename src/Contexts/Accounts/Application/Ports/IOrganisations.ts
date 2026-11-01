import { Organisation } from '@Contexts/Accounts/Domain/Organisation/Organisation';

/** The organisations as the write side needs them: whole aggregates, saved once as they were created. */
export interface IOrganisations {
  save(organisation: Organisation): Promise<void>;
}
