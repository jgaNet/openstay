import { Id, IResult } from '@Architecture/Domain';

import { Organisation } from '@Contexts/Accounts/Domain/Organisation/Organisation';

/** Loads and saves organisations. The save checks the version it was read at (a conflict is refused, never overwritten). */
export interface IOrganisationRepository {
  findById(id: Id): Promise<Organisation | undefined>;
  save(organisation: Organisation): Promise<IResult<unknown>>;
}
