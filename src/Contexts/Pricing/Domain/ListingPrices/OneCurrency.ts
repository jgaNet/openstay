import { IResult, Result } from '@Architecture/Domain';

import { ListingsInSeveralCurrencies } from './PricingExceptions';

/**
 * A season set on several listings at once has one price for all of them: they must share one currency, or the change is refused for
 * all of them (feature 87, ADR 86). A rule across the listings' prices, decided before any of them changes.
 */
export function shareOneCurrency(currencies: string[]): IResult<undefined> {
  const distinct = [...new Set(currencies)].sort();
  return distinct.length > 1 ? Result.fail(new ListingsInSeveralCurrencies(distinct)) : Result.ok();
}
