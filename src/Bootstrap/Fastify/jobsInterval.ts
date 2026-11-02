/** The jobs nobody asks for run every 60 seconds when JOBS_INTERVAL_SECONDS is not set. */
const DEFAULT_JOBS_INTERVAL_SECONDS = 60;

/**
 * How often the jobs nobody asks for run (lapses, refunds, and the payouts and retries to come), in seconds, from the
 * environment (JOBS_INTERVAL_SECONDS). A value that is not a whole number of seconds, at least 1, stops the application at start.
 */
export function jobsIntervalSeconds(raw: string | undefined = process.env.JOBS_INTERVAL_SECONDS): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_JOBS_INTERVAL_SECONDS;
  const seconds = Number(raw);
  if (!Number.isInteger(seconds) || seconds < 1) {
    throw new Error(`JOBS_INTERVAL_SECONDS must be a whole number of seconds, at least 1, not "${raw}"`);
  }
  return seconds;
}
