/** A quote is valid for 1800 seconds (half an hour) when QUOTE_TTL_SECONDS is not set. */
const DEFAULT_QUOTE_TTL_SECONDS = 1800;

/**
 * How long a quote stays valid, in seconds, from the environment (QUOTE_TTL_SECONDS). The composition root reads it
 * once and gives it to the quote handler. A value that is not a whole number of seconds, at least 1, stops the
 * application at start: a misconfigured validity is a programming error, not a refusal to a traveller.
 */
export function quoteTtlSeconds(raw: string | undefined = process.env.QUOTE_TTL_SECONDS): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_QUOTE_TTL_SECONDS;
  const seconds = Number(raw);
  if (!Number.isInteger(seconds) || seconds < 1) {
    throw new Error(`QUOTE_TTL_SECONDS must be a whole number of seconds, at least 1, not "${raw}"`);
  }
  return seconds;
}
