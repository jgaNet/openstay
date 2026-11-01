import { requireNumber, requireObject } from '../fields';
import { HttpError } from '../http';
import { NightRange, parseNightRange } from './calendar';

/** The lowest nightly price a season may set, in cents: the same floor a listing's own nightly price has. */
export const MIN_SEASONAL_PRICE = 100;

/** A season a host sets: a range of nights, and the price each of them costs. */
export interface Season extends NightRange {
  nightlyPrice: number;
}

/** One night of a price list: its date, and what it costs in cents. */
export interface PriceNight {
  date: string;
  nightlyPrice: number;
}

/**
 * The season a host sets: `{ from, to, nightlyPrice }` in the body. The range is checked as a range is everywhere
 * (see `parseNightRange`). A missing or mistyped field is `400`; a price that is not a whole number of cents from
 * `MIN_SEASONAL_PRICE` up is `422`.
 */
export function parseSeason(body: unknown): Season {
  const range = parseNightRange(body);
  const nightlyPrice = requireNumber(requireObject(body), 'nightlyPrice');
  if (!Number.isInteger(nightlyPrice) || nightlyPrice < MIN_SEASONAL_PRICE) {
    throw new HttpError(422, `nightlyPrice must be a whole number of cents, at least ${MIN_SEASONAL_PRICE}`);
  }
  return { ...range, nightlyPrice };
}
