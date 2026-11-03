import { isRecord, Problem } from './listing-description';

/** The fewest guests a host may say the price includes. */
export const MIN_FROM_GUESTS = 1;

/** The most guests a host may say the price includes. */
export const MAX_FROM_GUESTS = 20;

/**
 * The extra guests of a listing: the guests the price includes (`fromGuests`), and the fee per guest above them and per
 * night, in cents (`perGuestPerNight`). A listing has none until its host sets them.
 */
export interface ExtraGuests {
  readonly fromGuests: number;
  readonly perGuestPerNight: number;
}

/**
 * Reads the extra guests from a request body: both values at once. A value of the wrong JSON type is a 400; a number of
 * guests that is not a whole number from 1 to `MAX_FROM_GUESTS`, or a fee that is not a whole number of cents, 0 or more,
 * is a 422.
 */
export function describeExtraGuests(body: unknown): ExtraGuests | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const { fromGuests, perGuestPerNight } = body;
  if (typeof fromGuests !== 'number' || typeof perGuestPerNight !== 'number') {
    return { status: 400, error: 'fromGuests and perGuestPerNight must be numbers' };
  }
  if (!Number.isInteger(fromGuests) || fromGuests < MIN_FROM_GUESTS || fromGuests > MAX_FROM_GUESTS) {
    return {
      status: 422,
      error: `fromGuests must be a whole number of guests from ${MIN_FROM_GUESTS} to ${MAX_FROM_GUESTS}`,
    };
  }
  if (!Number.isInteger(perGuestPerNight) || perGuestPerNight < 0) {
    return { status: 422, error: 'perGuestPerNight must be a whole number of cents, 0 or more' };
  }
  return { fromGuests, perGuestPerNight };
}
