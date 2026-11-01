/** A hold runs for 900 seconds (fifteen minutes) when HOLD_TTL_SECONDS is not set. */
const DEFAULT_HOLD_TTL_SECONDS = 900;

/**
 * How long a hold runs, in seconds, from the environment (HOLD_TTL_SECONDS). The composition root reads it once and gives
 * it to the hold handler. A value that is not a whole number of seconds, at least 1, stops the application at start: a
 * misconfigured time is a programming error, not a refusal to a traveller.
 */
export function holdTtlSeconds(raw: string | undefined = process.env.HOLD_TTL_SECONDS): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_HOLD_TTL_SECONDS;
  const seconds = Number(raw);
  if (!Number.isInteger(seconds) || seconds < 1) {
    throw new Error(`HOLD_TTL_SECONDS must be a whole number of seconds, at least 1, not "${raw}"`);
  }
  return seconds;
}
