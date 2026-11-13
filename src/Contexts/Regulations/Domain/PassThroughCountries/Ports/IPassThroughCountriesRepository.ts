import { IResult } from '@Architecture/Domain';

import { PassThroughCountries } from '@Contexts/Regulations/Domain/PassThroughCountries/PassThroughCountries';

/**
 * The list of countries in storage: there is one, read as the aggregate it makes and saved at the version it was read at
 * (CONC-OPTIMISTIC). `current` answers nothing while no list was ever set.
 */
export interface IPassThroughCountriesRepository {
  current(): Promise<PassThroughCountries | undefined>;
  save(list: PassThroughCountries): Promise<IResult<undefined>>;
}
