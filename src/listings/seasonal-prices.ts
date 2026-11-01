import { describeNights, type NightRange } from './calendar';
import { isRecord, MIN_NIGHTLY_PRICE, Problem } from './listing-description';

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

/** The price of each of `nights`, in order: the season's price where a season covers it, else `nightlyPrice`. */
export function nightPrices(
  nights: readonly string[],
  nightlyPrice: number,
  seasons: ReadonlyMap<string, number>,
): number[] {
  return nights.map(night => seasons.get(night) ?? nightlyPrice);
}
