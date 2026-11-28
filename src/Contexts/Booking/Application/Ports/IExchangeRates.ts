import { ExchangeRateTable } from '@SharedKernel/Domain/ExchangeRate';

/**
 * The exchange rates, asked of Pricing through a port Booking owns (feature 88, ADR 87): how much of each rated currency one euro buys,
 * read at the moment of the search or the quote, so that an indicative price follows the rates of the moment. A currency with no rate is
 * absent. Pricing owns the rates; Booking shows them beside its own prices and never stores an indicative price.
 *
 * Contracts: `ExchangeRates` is the rates as a table of millionths of how much of each currency one euro buys.
 */
export interface IExchangeRates {
  rates(): Promise<ExchangeRateTable>;
}
