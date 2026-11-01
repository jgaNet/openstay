/** A request waits for its host for 86400 seconds (one day) when BOOKING_REQUEST_TTL_SECONDS is not set. */
const DEFAULT_BOOKING_REQUEST_TTL_SECONDS = 86400;

/**
 * How long a request waits for its host's decision, in seconds, from the environment (BOOKING_REQUEST_TTL_SECONDS). The
 * composition root reads it once and gives it to the booking handler. A value that is not a whole number of seconds, at
 * least 1, stops the application at start: a misconfigured time is a programming error, not a refusal to a traveller.
 */
export function bookingRequestTtlSeconds(raw: string | undefined = process.env.BOOKING_REQUEST_TTL_SECONDS): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_BOOKING_REQUEST_TTL_SECONDS;
  const seconds = Number(raw);
  if (!Number.isInteger(seconds) || seconds < 1) {
    throw new Error(`BOOKING_REQUEST_TTL_SECONDS must be a whole number of seconds, at least 1, not "${raw}"`);
  }
  return seconds;
}
