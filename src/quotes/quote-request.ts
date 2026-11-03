import { describeNights, type NightRange } from '../listings/calendar';
import { isRecord, Problem } from '../listings/listing-description';
import { normaliseCode } from '../promotions/promotion-code';

/** A quote asked for: a listing, the nights of the stay, the number of guests, and the promotion code given, if any. */
export interface QuoteRequest {
  readonly listingId: string;
  readonly range: NightRange;
  readonly guests: number;
  /** The code in capitals, or `null` when none was given. */
  readonly code: string | null;
}

/**
 * Reads a quote request from a body. A field of the wrong JSON type is a 400 (a `code`, when given, must be a string); a
 * value that is not a real date range or not a whole number of guests from 1 is a 422.
 */
export function describeQuoteRequest(body: unknown): QuoteRequest | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const { listingId, checkIn, checkOut, guests, code } = body;
  if (typeof listingId !== 'string' || typeof guests !== 'number') {
    return { status: 400, error: 'listingId must be a string, and guests a number' };
  }
  if (code !== undefined && code !== null && typeof code !== 'string') {
    return { status: 400, error: 'code must be a string' };
  }
  const range = describeNights(checkIn, checkOut);
  if ('error' in range) {
    return range;
  }
  if (!Number.isInteger(guests) || guests < 1) {
    return { status: 422, error: 'guests must be a whole number, at least 1' };
  }
  return { listingId, range, guests, code: typeof code === 'string' ? normaliseCode(code) : null };
}
