import { describeNights, type NightRange } from '../listings/calendar';
import { isRecord, Problem } from '../listings/listing-description';

/** A quote asked for: a listing, the nights of the stay, and the number of guests. */
export interface QuoteRequest {
  readonly listingId: string;
  readonly range: NightRange;
  readonly guests: number;
}

/**
 * Reads a quote request from a body. A field of the wrong JSON type is a 400; a value that is not a real date range or
 * not a whole number of guests from 1 is a 422.
 */
export function describeQuoteRequest(body: unknown): QuoteRequest | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const { listingId, checkIn, checkOut, guests } = body;
  if (typeof listingId !== 'string' || typeof guests !== 'number') {
    return { status: 400, error: 'listingId must be a string, and guests a number' };
  }
  const range = describeNights(checkIn, checkOut);
  if ('error' in range) {
    return range;
  }
  if (!Number.isInteger(guests) || guests < 1) {
    return { status: 422, error: 'guests must be a whole number, at least 1' };
  }
  return { listingId, range, guests };
}
