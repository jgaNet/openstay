import { ExchangeRateTable } from '@SharedKernel/Domain/ExchangeRate';

/**
 * The read side of the exchange rates: what Pricing answers to anyone who asks, and what Booking reads through its own port to show an
 * indicative price (ADR 87). A rate that was never set is absent from the table, and no table at all reads `{}`.
 */
export interface IExchangeRateQueries {
  rates(): Promise<ExchangeRateTable>;
}
