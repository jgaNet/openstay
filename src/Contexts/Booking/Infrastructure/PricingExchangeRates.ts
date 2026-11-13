import { ExchangeRateTable } from '@SharedKernel/Domain/ExchangeRate';

import { IExchangeRates } from '@Contexts/Booking/Application/Ports/IExchangeRates';
import { IExchangeRateQueries } from '@Contexts/Pricing/Domain/ExchangeRates/Ports/IExchangeRateQueries';

/** Answers Booking's IExchangeRates from Pricing's read model, which holds the rates an administrator set (feature 88, ADR 87). */
export class PricingExchangeRates implements IExchangeRates {
  constructor(private readonly queries: IExchangeRateQueries) {}

  rates(): Promise<ExchangeRateTable> {
    return this.queries.rates();
  }
}
