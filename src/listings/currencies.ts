import { Refusal } from '../errors';

/**
 * The currencies a listing's amounts may be in (request 87), as ISO 4217 codes in capitals. Every amount stays an integer in the
 * currency's minor unit: cents, pence, centimes, or yen for JPY, which has none smaller.
 */
export const CURRENCIES = ['CHF', 'EUR', 'GBP', 'JPY'] as const;
export type Currency = (typeof CURRENCIES)[number];

/** The currency a listing is in until its host sets another, and the currency of every listing made before currencies were kept. */
export const DEFAULT_CURRENCY: Currency = 'EUR';

/** The minor unit of each currency: how many digits its amounts have after the point. JPY has none. */
export const MINOR_UNITS: Record<Currency, number> = { CHF: 2, EUR: 2, GBP: 2, JPY: 0 };

/**
 * Checks a currency code: one of `CURRENCIES`, exactly as written, in capitals. Anything else, a lower-case code included, is
 * refused with a 422.
 */
export function checkCurrency(input: unknown): Currency {
  const currency = CURRENCIES.find(code => code === input);
  if (currency === undefined) {
    throw new Refusal(422, `the currency is one of ${CURRENCIES.join(', ')}`);
  }
  return currency;
}

/**
 * Checks a currency a query names, when it names one: one of `CURRENCIES`, or `undefined` when it names none. Anything else is
 * refused with a 400, as the other query fields are.
 */
export function currencyOfQuery(text: string | undefined): Currency | undefined {
  if (text === undefined) {
    return undefined;
  }
  const currency = CURRENCIES.find(code => code === text);
  if (currency === undefined) {
    throw new Refusal(400, `the currency is one of ${CURRENCIES.join(', ')}, not ${text}`);
  }
  return currency;
}

/** Reads the currency a row keeps. Only `checkCurrency` writes one, so a stored code is one of `CURRENCIES`. */
export function currencyOf(value: unknown): Currency {
  return value as Currency;
}
