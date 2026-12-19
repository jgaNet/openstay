/**
 * How a booking whose telling to the channel manager failed is told again (ADR 183): later and later, then given up. After its first
 * failure it is told again a minute later, after its second five minutes later, after its third thirty, and then every hour; three days
 * after its first failure it is given up, and the connection notes it as not told (`gaveUp`), for its organisation to tell the channel
 * manager by hand.
 */
export const RETRY_DELAYS_MINUTES = [1, 5, 30, 60] as const;

/** Three days after a booking's first failed telling, it is no longer told again. */
export const GIVE_UP_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

/** The failed tellings of a booking and subject: how many, the first and the last (ISO 8601). */
export interface TellingAttempts {
  attempts: number;
  firstFailedAt: string;
  lastFailedAt: string;
}

/** When a booking that failed `attempts` times, the last at `lastFailedAt`, is told again. */
export function nextTellingAt(failed: TellingAttempts): Date {
  const minutes = RETRY_DELAYS_MINUTES[Math.min(failed.attempts, RETRY_DELAYS_MINUTES.length) - 1];
  return new Date(new Date(failed.lastFailedAt).getTime() + minutes * 60 * 1000);
}

/**
 * What to do, at `now`, with a booking to tell: tell it (it never failed, or its delay is past), wait (its delay is not past), or give
 * it up (its first failure is three days old or more).
 */
export function tellingDecision(failed: TellingAttempts | null, now: Date): 'tell' | 'wait' | 'giveUp' {
  if (!failed) return 'tell';
  if (now.getTime() - new Date(failed.firstFailedAt).getTime() >= GIVE_UP_AFTER_MS) return 'giveUp';
  return now.getTime() < nextTellingAt(failed).getTime() ? 'wait' : 'tell';
}
