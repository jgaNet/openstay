import { IResult, Result } from '@Architecture/Domain';
import { convertIndicatively, ExchangeRateTable } from '@SharedKernel/Domain/ExchangeRate';
import { Currency, CurrencyCode } from '@SharedKernel/Domain/Money';

/** An indicative price of a nightly price: the listing's nightly price in the display currency (feature 88, ADR 87). */
export interface IndicativeNightlyPrice {
  currency: CurrencyCode;
  nightlyPrice: number;
  rate: number;
}

/** An indicative price of a quote's total: the total in the display currency (feature 88, ADR 87). */
export interface IndicativeTotal {
  currency: CurrencyCode;
  total: number;
  rate: number;
}

/**
 * The currency a search or a quote asks its amounts to be shown in, from the `display` the traveller gave: one of the four currencies,
 * in capitals; none asked is `null`, and any other is refused with InvalidCurrency.
 */
export function displayCurrency(raw: unknown): IResult<CurrencyCode | null> {
  if (raw === undefined || raw === null) return Result.ok(null);
  const currency = Currency.create(raw);
  if (currency.isFailure()) return Result.fail(currency.error);
  return Result.ok(currency.data.code);
}

/**
 * An amount in `from` shown in the `display` currency, at the rates of the moment, or `null` when none is asked, when the two are the
 * same, or when either has no rate: an indicative price is never shown then. The amount is converted once, rounded half up to the display
 * currency's minor unit, and the rate is the display currency's rate divided by the listing's, rounded to six decimals (ADR 87).
 */
export function indicativeOf(
  amount: number,
  from: string,
  display: CurrencyCode | null,
  rates: ExchangeRateTable,
): { amount: number; rate: number } | null {
  if (display === null) return null;
  const source = Currency.create(from);
  if (source.isFailure()) return null;
  return convertIndicatively(amount, source.data.code, display, rates);
}
