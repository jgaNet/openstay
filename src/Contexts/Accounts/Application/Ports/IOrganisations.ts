import { IResult } from '@Architecture/Domain';

import { Organisation } from '@Contexts/Accounts/Domain/Organisation/Organisation';

/** The organisations as aggregates: loaded and saved whole, members included. Creating one needs no fact of the collection. */
export interface IOrganisations {
  /** The organisation with this id, or null when there is none. */
  findById(id: string): Promise<Organisation | null>;
  save(organisation: Organisation): Promise<IResult<undefined>>;
}
