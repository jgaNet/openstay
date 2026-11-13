import { CurrencyCode } from '@SharedKernel/Domain/Money';
import { ExchangeRateTable, RATE_SCALE } from '@SharedKernel/Domain/ExchangeRate';

/**
 * The exchange rates as Pricing answers them to anyone: the base is always the euro, and each rate is how much of its currency one
 * euro buys, as a number with at most six decimals (feature 88, ADR 87). `rates` is `{}` until an administrator sets them.
 */
export interface ExchangeRatesView {
  base: 'EUR';
  rates: Partial<Record<Exclude<CurrencyCode, 'EUR'>, number>>;
}

/** The view of the rates a table holds: each rate in millionths becomes the number a client reads. */
export function viewOf(table: ExchangeRateTable): ExchangeRatesView {
  const rates: ExchangeRatesView['rates'] = {};
  for (const currency of ['CHF', 'GBP', 'JPY'] as const) {
    const micro = table[currency];
    if (micro !== undefined) rates[currency] = micro / RATE_SCALE;
  }
  return { base: 'EUR', rates };
}
