import { IResult } from '@Architecture/Domain';

import { Organisation } from '@Contexts/Accounts/Domain/Organisation/Organisation';

/** The organisations as aggregates: loaded and saved whole. Creating one needs no fact of the collection. */
export interface IOrganisations {
  save(organisation: Organisation): Promise<IResult<undefined>>;
}
