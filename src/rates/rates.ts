import { recordDecision } from '../audit/audit';
import { clockIso } from '../clock';
import type { Database } from '../database';
import { Refusal } from '../errors';
import { Currency, CURRENCIES, currencyOf, currencyOfQuery, MINOR_UNITS } from '../listings/currencies';
import { inTransaction } from '../transactions';

/**
 * The rates (request 88): how much of each currency one euro buys. `base` is always euros, whose rate is 1, so only the other
 * currencies have a rate an administrator sets. A rate is kept in millionths, as a whole number, so arithmetic on it is exact.
 */
export const BASE = 'EUR' as const;
export const RATED = CURRENCIES.filter(currency => currency !== BASE) as Exclude<Currency, typeof BASE>[];
export type RatedCurrency = (typeof RATED)[number];

/** The rates in force: the millionths of each currency that has one. A currency left out has no rate. */
export type RateTable = Partial<Record<Currency, bigint>>;

/** One millionth is the unit rates are kept in: a rate of 0.85 is 850,000 of them. */
const SCALE = 1_000_000n;

/**
 * The largest rate: the largest whole number of millionths a JSON number holds exactly, so every rate kept can be read back as
 * the number it was given.
 */
const LARGEST_RATE = BigInt(Number.MAX_SAFE_INTEGER);

/** A decimal number as `String` writes a positive JavaScript number without an exponent: digits, then an optional fraction. */
const DECIMAL = /^(\d+)(?:\.(\d+))?$/;

/**
 * Checks one rate an administrator gives: a number above 0 with at most 6 decimals, which is kept in millionths. Anything else is
 * refused with a 422, and so is a rate too large to keep exactly.
 */
export function checkRate(value: unknown, currency: RatedCurrency): bigint {
  const match = typeof value === 'number' && value > 0 ? DECIMAL.exec(String(value)) : null;
  const fraction = match?.[2] ?? '';
  if (match === null || fraction.length > 6) {
    throw new Refusal(422, `the rate of ${currency} is a number above 0 with at most 6 decimals`);
  }
  const millionths = BigInt(match[1] + fraction.padEnd(6, '0'));
  if (millionths > LARGEST_RATE) {
    const whole = LARGEST_RATE / SCALE;
    const fractional = (LARGEST_RATE % SCALE).toString().padStart(6, '0');
    throw new Refusal(422, `the rate of ${currency} is at most ${whole}.${fractional}`);
  }
  return millionths;
}

/**
 * Checks the rates an administrator sets (request 88): `base` must be EUR, and `rates` may give a rate for each of GBP, CHF and JPY,
 * any of them left out. Anything else is refused with a 422, and nothing is set. Returns the rates in millionths.
 */
export function checkRates(base: unknown, rates: Record<string, unknown>): RateTable {
  if (base !== BASE) {
    throw new Refusal(422, `the base is ${BASE}`);
  }
  const named = Object.keys(rates);
  const unknown = named.find(currency => !RATED.some(rated => rated === currency));
  if (unknown !== undefined) {
    throw new Refusal(422, `a rate is for ${RATED.join(', ')}, not ${unknown}`);
  }
  const table: RateTable = {};
  for (const currency of RATED) {
    if (rates[currency] !== undefined) {
      table[currency] = checkRate(rates[currency], currency);
    }
  }
  return table;
}

/** The rates as they are answered: a number for each currency that has one, in the order of `CURRENCIES`, and `{}` until set. */
export function ratesJson(table: RateTable): Partial<Record<RatedCurrency, number>> {
  const answer: Partial<Record<RatedCurrency, number>> = {};
  for (const currency of RATED) {
    const millionths = table[currency];
    if (millionths !== undefined) {
      answer[currency] = Number(millionths) / Number(SCALE);
    }
  }
  return answer;
}

/** The millionths of a currency in a table: a euro's is 1, and a currency with no rate has none (`undefined`). */
function millionthsOf(currency: Currency, table: RateTable): bigint | undefined {
  return currency === BASE ? SCALE : table[currency];
}

/**
 * How much of `to` one unit of `from` buys, rounded half up to 6 decimals (request 88): the rate of `to` divided by the rate of `from`.
 * `undefined` when either currency has no rate. For GBP at 0.85 and EUR at 1, a euro buys 0.85 pounds, and a pound buys 1.176471 euros.
 */
export function indicativeRate(from: Currency, to: Currency, table: RateTable): number | undefined {
  const fromRate = millionthsOf(from, table);
  const toRate = millionthsOf(to, table);
  if (fromRate === undefined || toRate === undefined) {
    return undefined;
  }
  // toRate / fromRate, in millionths, rounded half up: a positive quotient rounded half up is floor((2n + d) / 2d).
  const millionths = (2n * toRate * SCALE + fromRate) / (2n * fromRate);
  return Number(millionths) / Number(SCALE);
}

/**
 * An amount in `from`'s minor unit, converted to `to`'s minor unit at the rates themselves and rounded half up once (request 88).
 * `undefined` when either currency has no rate. A total of 12,345 euro cents is 10,493 pence at GBP 0.85, and 10,000 of them are
 * 16,000 yen at JPY 160.
 */
export function indicativeAmount(amount: number, from: Currency, to: Currency, table: RateTable): number | undefined {
  const fromRate = millionthsOf(from, table);
  const toRate = millionthsOf(to, table);
  if (fromRate === undefined || toRate === undefined) {
    return undefined;
  }
  // amount × (toRate / fromRate) × 10^(to's digits − from's digits): the numerator and denominator kept whole, the power of ten in one of them.
  const digits = MINOR_UNITS[to] - MINOR_UNITS[from];
  let numerator = BigInt(amount) * toRate;
  let denominator = fromRate;
  if (digits >= 0) {
    numerator *= 10n ** BigInt(digits);
  } else {
    denominator *= 10n ** BigInt(-digits);
  }
  return Number((2n * numerator + denominator) / (2n * denominator));
}

/** What an indicative amount shows: the display currency, the amount in its minor unit, and the rate. */
export interface Indicative {
  currency: Currency;
  amount: number;
  rate: number;
}

/**
 * The indicative amount of an amount in `from` (request 88), in `display`. Absent (`undefined`) when no display is asked, when it is
 * the amount's own currency, or when either has no rate.
 */
export function indicativeOf(
  from: Currency,
  amount: number,
  display: Currency | undefined,
  table: RateTable,
): Indicative | undefined {
  if (display === undefined || display === from) {
    return undefined;
  }
  const converted = indicativeAmount(amount, from, display, table);
  const rate = indicativeRate(from, display, table);
  if (converted === undefined || rate === undefined) {
    return undefined;
  }
  return { currency: display, amount: converted, rate };
}

/** The display currency a request asks for (`display`, one of the four), or `undefined` when it asks for none. Otherwise a 400. */
export function displayOfQuery(value: unknown): Currency | undefined {
  if (value !== undefined && typeof value !== 'string') {
    throw new Refusal(400, 'the display is given once');
  }
  return currencyOfQuery(value);
}

/** The rates as kept: the table of every rate in force. */
export class Rates {
  constructor(private readonly database: Database) {}

  /** The rates in force, read as they are stored. A read stores nothing. */
  async current(): Promise<RateTable> {
    const rows = await this.database
      .prepare('SELECT currency, millionths FROM currency_rates')
      .all<{ currency: string; millionths: number }>();
    const table: RateTable = {};
    for (const row of rows) {
      table[currencyOf(row.currency)] = BigInt(row.millionths);
    }
    return table;
  }

  /**
   * Sets the rates, replacing all of them, and writes the entry of the audit log in the same transaction (request 88). Refused (422)
   * for a base other than EUR, a rate for another currency, or a rate that is not valid; then nothing is set. Answers the rates as kept.
   */
  async set(adminId: string, base: unknown, rates: Record<string, unknown>): Promise<RateTable> {
    const table = checkRates(base, rates);
    return inTransaction(this.database, async () => {
      await this.database.prepare('DELETE FROM currency_rates').run();
      for (const currency of RATED) {
        const millionths = table[currency];
        if (millionths !== undefined) {
          await this.database
            .prepare('INSERT INTO currency_rates (currency, millionths) VALUES (?, ?)')
            .run(currency, Number(millionths));
        }
      }
      await recordDecision(this.database, {
        at: clockIso(),
        adminId,
        action: 'rates-set',
        subjectId: 'rates',
        note: null,
      });
      return table;
    });
  }
}
