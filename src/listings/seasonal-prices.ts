import { describeNights, type NightRange } from './calendar';
import { parseDate } from './dates';
import { isRecord, MIN_NIGHTLY_PRICE, Problem } from './listing-description';

/** The most nights one bulk price request may set: a year and a day, so that a leap year is covered whole. */
export const MAX_PRICED_NIGHTS = 366;

/** One night and the nightly price it takes, in cents. */
export interface NightPrice {
  readonly night: string;
  readonly nightlyPrice: number;
}

/** A season: a nightly price, in cents, for every night of a range. */
export interface Season {
  readonly range: NightRange;
  readonly nightlyPrice: number;
}

/**
 * Reads a season from a request body: the range of nights (`from`, `to`) and the `nightlyPrice`. The range is read as
 * `describeNights` reads it. A price that is not a number is a 400; one that is not a whole number of cents, at least
 * `MIN_NIGHTLY_PRICE`, is a 422.
 */
export function describeSeason(body: unknown): Season | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const range = describeNights(body.from, body.to);
  if ('error' in range) {
    return range;
  }
  const { nightlyPrice } = body;
  if (typeof nightlyPrice !== 'number') {
    return { status: 400, error: 'nightlyPrice must be a number' };
  }
  if (!Number.isInteger(nightlyPrice) || nightlyPrice < MIN_NIGHTLY_PRICE) {
    return {
      status: 422,
      error: `the seasonal nightly price must be a whole number of cents, at least ${MIN_NIGHTLY_PRICE}`,
    };
  }
  return { range, nightlyPrice };
}

/**
 * Reads the nights of a bulk price request from its body: `prices`, a list of `{ date, nightlyPrice }`, one entry per night.
 * A body or entry of the wrong JSON type, or a missing date or price, is a 400. A list with no entry or more than
 * `MAX_PRICED_NIGHTS`, a date that is not a real `YYYY-MM-DD` date or is before `today`, a date given twice, or a price that
 * is not a whole number of cents at least `MIN_NIGHTLY_PRICE`, is a 422. Any refusal refuses the whole list.
 */
export function describeNightPrices(body: unknown, today: string): NightPrice[] | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const entries = body.prices;
  if (!Array.isArray(entries) || !entries.every(isRecord)) {
    return { status: 400, error: 'prices must be a list of { date, nightlyPrice } objects' };
  }
  if (!entries.every(entry => typeof entry.date === 'string' && typeof entry.nightlyPrice === 'number')) {
    return { status: 400, error: 'each price needs a date written YYYY-MM-DD and a nightlyPrice that is a number' };
  }
  if (entries.length < 1 || entries.length > MAX_PRICED_NIGHTS) {
    return { status: 422, error: `prices must name from 1 to ${MAX_PRICED_NIGHTS} nights` };
  }
  const nights = new Set<string>();
  const prices: NightPrice[] = [];
  for (const entry of entries as { date: string; nightlyPrice: number }[]) {
    if (parseDate(entry.date) === undefined) {
      return { status: 422, error: `${entry.date} is not a real date written YYYY-MM-DD` };
    }
    if (entry.date < today) {
      return { status: 422, error: `${entry.date} is in the past: a night's price is set from today on` };
    }
    if (!Number.isInteger(entry.nightlyPrice) || entry.nightlyPrice < MIN_NIGHTLY_PRICE) {
      return {
        status: 422,
        error: `the nightly price of ${entry.date} must be a whole number of cents, at least ${MIN_NIGHTLY_PRICE}`,
      };
    }
    if (nights.has(entry.date)) {
      return { status: 422, error: `${entry.date} is given twice: a night is priced once` };
    }
    nights.add(entry.date);
    prices.push({ night: entry.date, nightlyPrice: entry.nightlyPrice });
  }
  return prices;
}

/** The price of each of `nights`, in order: the season's price where a season covers it, else `nightlyPrice`. */
export function nightPrices(
  nights: readonly string[],
  nightlyPrice: number,
  seasons: ReadonlyMap<string, number>,
): number[] {
  return nights.map(night => seasons.get(night) ?? nightlyPrice);
}
