import { CurrencyCode } from './Money';

/**
 * A rate is kept as an integer in millionths: how much of a currency one euro buys, times 1,000,000, so that a rate of 0.85 is
 * 850000 and no rate has more than six decimals (ADR 87). The euro's rate is always 1,000,000.
 */
export const RATE_SCALE = 1_000_000;

/**
 * The rates of the currencies, each in millionths of how much of it one euro buys. A currency with no rate is absent: there is no
 * indicative price in it until an administrator sets one. The euro is never absent: its rate is 1.
 */
export type ExchangeRateTable = Partial<Record<CurrencyCode, number>>;

/** The minor units in one major unit of each currency: 100 for cents, pence and centimes, 1 for yen, which has none smaller (ADR 86). */
const MINOR_UNITS_PER_MAJOR: Record<CurrencyCode, number> = { CHF: 100, EUR: 100, GBP: 100, JPY: 1 };

/** The rate of a currency in millionths, the euro's always 1,000,000; `undefined` when the currency has no rate. */
export function rateOf(rates: ExchangeRateTable, currency: CurrencyCode): number | undefined {
  return currency === 'EUR' ? RATE_SCALE : rates[currency];
}

/**
 * A rate as an administrator wrote it, a number above 0 with at most six decimals, in millionths; `null` for any other number, and
 * for a number written with an exponent. The decimals are read as text, so that 0.85 is exactly 850000.
 */
export function rateInMillionths(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  const text = String(value);
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  if (fraction.length > 6) return null;
  const micro = Number(whole) * RATE_SCALE + Number(fraction.padEnd(6, '0'));
  if (!Number.isSafeInteger(micro) || micro <= 0) return null;
  return micro;
}

/** The result of an indicative conversion: the amount in the display currency's minor unit, and the rate it was made at. */
export interface IndicativeConversion {
  /** The amount, in the display currency's minor unit, converted at the rates and rounded half up once. */
  amount: number;
  /** How much of the display currency one unit of the listing's currency buys, rounded to six decimals. */
  rate: number;
}

/**
 * Converts an amount in one currency into another at the rates the table states (ADR 87). The amount is computed exactly, with the
 * rates themselves rather than the rounded rate, and rounded half up once, to the display currency's minor unit. The rate is the
 * display currency's rate divided by the source's, rounded to six decimals. `null` when both currencies are the same, or when either
 * has no rate: an indicative price is never shown then.
 */
export function convertIndicatively(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rates: ExchangeRateTable,
): IndicativeConversion | null {
  if (from === to) return null;
  const rateFrom = rateOf(rates, from);
  const rateTo = rateOf(rates, to);
  if (rateFrom === undefined || rateTo === undefined) return null;

  const from_ = BigInt(rateFrom);
  const to_ = BigInt(rateTo);
  const scale = BigInt(RATE_SCALE);
  const converted = roundHalfUp(
    BigInt(amount) * to_ * BigInt(MINOR_UNITS_PER_MAJOR[to]),
    from_ * BigInt(MINOR_UNITS_PER_MAJOR[from]),
  );
  const rate = roundHalfUp(to_ * scale, from_);
  return { amount: Number(converted), rate: Number(rate) / RATE_SCALE };
}

/** The quotient of two non-negative integers, rounded half up. */
function roundHalfUp(numerator: bigint, denominator: bigint): bigint {
  return (2n * numerator + denominator) / (2n * denominator);
}
