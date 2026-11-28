import { IExchangeRateQueries } from '@Contexts/Pricing/Domain/ExchangeRates/Ports/IExchangeRateQueries';
import { IExchangeRates } from '@Contexts/Payments/Application/Ports/IExchangeRates';
import { ExchangeRateTable } from '@SharedKernel/Domain/ExchangeRate';

/**
 * Answers Payments' `IExchangeRates` from Pricing's read model (ADR 93, ADR 87): the rates an administrator set, which Pricing keeps. The
 * yearly report on hosts counts an amount in euros at them and keeps none of them.
 */
export class PricingExchangeRates implements IExchangeRates {
  constructor(private readonly exchangeRates: IExchangeRateQueries) {}

  rates(): Promise<ExchangeRateTable> {
    return this.exchangeRates.rates();
  }
}
