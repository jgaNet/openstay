import { IResult } from '@Architecture/Domain';

import { ExchangeRates } from '@Contexts/Pricing/Domain/ExchangeRates/ExchangeRates';

/**
 * The exchange rates in storage: there is one set of them, read as the aggregate it makes and saved at the version it was read at
 * (CONC-OPTIMISTIC). `current` answers nothing while no rate was ever set.
 */
export interface IExchangeRatesRepository {
  current(): Promise<ExchangeRates | undefined>;
  save(rates: ExchangeRates): Promise<IResult<undefined>>;
}
