import { ExchangeRateTable } from '@SharedKernel/Domain/ExchangeRate';

/**
 * The exchange rates an administrator set, as Pricing answers them, for the yearly report on hosts to count an amount in euros (feature 94,
 * ADR 93, ADR 87). Payments owns the question; the answer comes from an adapter over Pricing's read model. Nothing is kept here.
 */
export interface IExchangeRates {
  rates(): Promise<ExchangeRateTable>;
}
