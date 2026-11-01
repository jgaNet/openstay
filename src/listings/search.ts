import { Refusal } from '../errors';

/**
 * What a traveller searches for. `checkIn` and `checkOut` are both given or both absent; the stay is
 * the nights from `checkIn` up to, not including, `checkOut`. Dates are `YYYY-MM-DD`.
 */
export interface Search {
  city: string;
  guests: number;
  checkIn?: string;
  checkOut?: string;
}

/** The query string of a search, as it arrives: every field is text, and may be missing. */
export interface SearchQuery {
  city?: unknown;
  checkIn?: unknown;
  checkOut?: unknown;
  guests?: unknown;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const WHOLE = /^\d+$/;

/** A query field given once as text, or `undefined` when it is not given. */
function given(value: unknown, name: string): string | undefined {
  if (value === undefined || typeof value === 'string') {
    return value;
  }
  throw new Refusal(400, `${name} is given once`);
}

/** The UTC midnight of a real `YYYY-MM-DD` date, or `undefined` when the text is not one. */
function dayOf(text: string): number | undefined {
  if (!DATE.test(text)) {
    return undefined;
  }
  const [year, month, day] = text.split('-').map(Number);
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real ? time : undefined;
}

/** Checks a search. A search that makes no sense is refused with a 400. */
export function parseSearch(query: SearchQuery): Search {
  const city = (given(query.city, 'the city') ?? '').trim();
  if (city.length === 0) {
    throw new Refusal(400, 'the city is needed');
  }

  const checkIn = given(query.checkIn, 'the check-in');
  const checkOut = given(query.checkOut, 'the check-out');
  if ((checkIn === undefined) !== (checkOut === undefined)) {
    throw new Refusal(400, 'a stay needs both a check-in and a check-out');
  }

  const guestsText = given(query.guests, 'the guests');
  const guests = guestsText === undefined ? 1 : WHOLE.test(guestsText) ? Number(guestsText) : NaN;
  if (!Number.isSafeInteger(guests) || guests < 1) {
    throw new Refusal(400, 'the guests are at least 1');
  }

  if (checkIn === undefined || checkOut === undefined) {
    return { city, guests };
  }
  const arrival = dayOf(checkIn);
  const departure = dayOf(checkOut);
  if (arrival === undefined || departure === undefined) {
    throw new Refusal(400, 'the dates are YYYY-MM-DD, real days');
  }
  if (departure <= arrival) {
    throw new Refusal(400, 'the check-out is after the check-in, so the stay has at least one night');
  }
  return { city, guests, checkIn, checkOut };
}
