import { BOOKING_MODES, BookingMode, CANCELLATION_POLICIES, CancellationPolicy, ListingDescription } from './listing';

export const MAX_TITLE_LENGTH = 100;
export const MAX_CAPACITY = 16;
export const MIN_NIGHTLY_PRICE = 100;

/** A refusal: the HTTP status and the message to answer with. */
export interface Problem {
  readonly status: number;
  readonly error: string;
}

export function isProblem(value: unknown): value is Problem {
  return typeof value === 'object' && value !== null && 'error' in value;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPolicy(value: string): value is CancellationPolicy {
  return (CANCELLATION_POLICIES as readonly string[]).includes(value);
}

function isBookingMode(value: string): value is BookingMode {
  return (BOOKING_MODES as readonly string[]).includes(value);
}

/**
 * Reads a listing description from a request body. A field of the wrong JSON type is a 400; a value out of its range
 * is a 422. The title and city are stored without the spaces around them.
 */
export function describeListing(body: unknown): ListingDescription | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const { title, city, capacity, nightlyPrice, cleaningFee, cancellationPolicy } = body;
  if (
    typeof title !== 'string' ||
    typeof city !== 'string' ||
    typeof cancellationPolicy !== 'string' ||
    typeof capacity !== 'number' ||
    typeof nightlyPrice !== 'number' ||
    typeof cleaningFee !== 'number'
  ) {
    return {
      status: 400,
      error:
        'title, city and cancellationPolicy must be strings, and capacity, nightlyPrice and cleaningFee must be numbers',
    };
  }

  const trimmedTitle = title.trim();
  if (trimmedTitle.length === 0 || [...trimmedTitle].length > MAX_TITLE_LENGTH) {
    return { status: 422, error: `the title must have 1 to ${MAX_TITLE_LENGTH} characters, and not only spaces` };
  }
  const trimmedCity = city.trim();
  if (trimmedCity.length === 0) {
    return { status: 422, error: 'the city must not be blank' };
  }
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > MAX_CAPACITY) {
    return { status: 422, error: `the capacity must be a whole number from 1 to ${MAX_CAPACITY}` };
  }
  if (!Number.isInteger(nightlyPrice) || nightlyPrice < MIN_NIGHTLY_PRICE) {
    return { status: 422, error: `the nightly price must be a whole number of cents, at least ${MIN_NIGHTLY_PRICE}` };
  }
  if (!Number.isInteger(cleaningFee) || cleaningFee < 0) {
    return { status: 422, error: 'the cleaning fee must be a whole number of cents, 0 or more' };
  }
  if (!isPolicy(cancellationPolicy)) {
    return { status: 422, error: `the cancellation policy must be one of: ${CANCELLATION_POLICIES.join(', ')}` };
  }
  return {
    title: trimmedTitle,
    city: trimmedCity,
    capacity,
    nightlyPrice,
    cleaningFee,
    cancellationPolicy,
  };
}

/**
 * Reads the tourist tax from a request body: the amount per guest and per night, in cents. A value of the wrong JSON
 * type is a 400; an amount that is not a whole number of cents, 0 or more, is a 422.
 */
export function describeTouristTax(body: unknown): number | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const { perGuestPerNight } = body;
  if (typeof perGuestPerNight !== 'number') {
    return { status: 400, error: 'perGuestPerNight must be a number of cents' };
  }
  if (!Number.isInteger(perGuestPerNight) || perGuestPerNight < 0) {
    return { status: 422, error: 'perGuestPerNight must be a whole number of cents, 0 or more' };
  }
  return perGuestPerNight;
}

/**
 * Reads the booking mode from a request body: `instant` or `request`. A value of the wrong JSON type is a 400; a mode
 * that is neither is a 422.
 */
export function describeBookingMode(body: unknown): BookingMode | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const { mode } = body;
  if (typeof mode !== 'string') {
    return { status: 400, error: 'mode must be a string' };
  }
  if (!isBookingMode(mode)) {
    return { status: 422, error: `the booking mode must be one of: ${BOOKING_MODES.join(', ')}` };
  }
  return mode;
}
