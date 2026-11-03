import { dayOf } from '../dates';
import { requireNumber, requireObject, requireString } from '../fields';
import { HttpError } from '../http';
import { NightRange, parseNightRange } from './calendar';

/** The lowest nightly price a season may set, in cents: the same floor a listing's own nightly price has. */
export const MIN_SEASONAL_PRICE = 100;

/** The most nights one bulk price change may name: a year and a day. */
export const MAX_PRICED_NIGHTS = 366;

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

/**
 * The prices a host sets for many nights at once: `{ prices: [{ date, nightlyPrice }] }` in the body, each night one
 * season of one night. All or none: a body is checked whole before any night takes its price. A missing or mistyped
 * field is `400`. Then `422` for any of these: a list of no night, or of more than `MAX_PRICED_NIGHTS`; a date that is
 * not a real date, or one before `today`; a night named twice; a price that is not a whole number of cents from
 * `MIN_SEASONAL_PRICE` up. Answers the nights in the order given.
 */
export function parsePrices(body: unknown, today: number): PriceNight[] {
  const value = requireObject(body).prices;
  if (value === undefined) {
    throw new HttpError(400, 'prices is required');
  }
  if (!Array.isArray(value)) {
    throw new HttpError(400, 'prices must be a list of { date, nightlyPrice }');
  }
  if (value.length === 0) {
    throw new HttpError(422, 'prices must name at least one night');
  }
  if (value.length > MAX_PRICED_NIGHTS) {
    throw new HttpError(422, `prices must name at most ${MAX_PRICED_NIGHTS} nights`);
  }
  const entries = value.map(entry => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new HttpError(400, 'each price must be an object with a date and a nightlyPrice');
    }
    const fields = entry as Record<string, unknown>;
    return { date: requireString(fields, 'date'), nightlyPrice: requireNumber(fields, 'nightlyPrice') };
  });
  const prices = entries.map(({ date, nightlyPrice }) => {
    const day = dayOf(date);
    if (day === undefined) {
      throw new HttpError(422, 'each date must be a date as YYYY-MM-DD');
    }
    if (day < today) {
      throw new HttpError(422, 'a date must not be before today');
    }
    if (!Number.isInteger(nightlyPrice) || nightlyPrice < MIN_SEASONAL_PRICE) {
      throw new HttpError(422, `nightlyPrice must be a whole number of cents, at least ${MIN_SEASONAL_PRICE}`);
    }
    return { date, nightlyPrice };
  });
  if (new Set(prices.map(price => price.date)).size !== prices.length) {
    throw new HttpError(422, 'prices must not name a night twice');
  }
  return prices;
}
