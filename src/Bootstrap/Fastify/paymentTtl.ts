/** A confirmed booking owes its payment within 3600 seconds (one hour) when PAYMENT_TTL_SECONDS is not set. */
const DEFAULT_PAYMENT_TTL_SECONDS = 3600;

/**
 * How long a confirmed booking has to be paid, in seconds from its confirmation, from the environment (PAYMENT_TTL_SECONDS).
 * The composition root reads it once and gives it to the handlers that confirm a booking. A value that is not a whole number
 * of seconds, at least 1, stops the application at start.
 */
export function paymentTtlSeconds(raw: string | undefined = process.env.PAYMENT_TTL_SECONDS): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_PAYMENT_TTL_SECONDS;
  const seconds = Number(raw);
  if (!Number.isInteger(seconds) || seconds < 1) {
    throw new Error(`PAYMENT_TTL_SECONDS must be a whole number of seconds, at least 1, not "${raw}"`);
  }
  return seconds;
}
