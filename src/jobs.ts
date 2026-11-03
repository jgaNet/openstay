import type { Database } from './database';
import { releaseLapsedBookings } from './bookings/lapse';
import type { Payouts } from './payments/payouts';
import type { Refunds } from './payments/refunds';
import { secondsFromEnvironment } from './seconds';

/** How often the work nobody asks for runs, in seconds, when `JOBS_INTERVAL_SECONDS` is not set. */
export const DEFAULT_JOBS_INTERVAL_SECONDS = 60;

/**
 * How often the work nobody asks for runs, from `JOBS_INTERVAL_SECONDS`. Unset or empty is the default. Anything else that is
 * not a whole number of seconds, 1 or more, stops the application from starting.
 */
export function jobsIntervalFromEnvironment(value: string | undefined): number {
  return secondsFromEnvironment('JOBS_INTERVAL_SECONDS', value, DEFAULT_JOBS_INTERVAL_SECONDS);
}

/**
 * The work nobody asks for: lapsing the bookings unpaid past their time, asking for the refunds still owed, and paying the hosts
 * what their paid bookings earned. A round runs once when the server starts and then at every interval, and a round is never run
 * over another. A round that fails is tried again at the next one: its work is kept until it is done, so nothing is lost. The
 * payouts come after the refunds, so a refund asked for in a round is counted before a payout is made. `run` runs one round now,
 * for the tests, at `now`, which a weekly schedule is decided by (see `Payouts`).
 */
export class Jobs {
  private timer: NodeJS.Timeout | undefined;
  private round: Promise<void> | undefined;
  private readonly stopping = new AbortController();

  constructor(
    private readonly database: Database,
    private readonly refunds: Refunds,
    private readonly payouts: Payouts,
    private readonly intervalSeconds: number,
  ) {}

  /** Starts the rounds: one now, then one at every interval, until `stop`. Calling it again is harmless. */
  start(): void {
    if (this.timer !== undefined || this.stopping.signal.aborted) {
      return;
    }
    this.timer = setInterval(() => void this.run(), this.intervalSeconds * 1000);
    // A timer that is only waiting does not keep the process alive: the server's own socket does.
    this.timer.unref();
    void this.run();
  }

  /** Runs one round at `now`, or waits for the round already running. */
  run(now: Date = new Date()): Promise<void> {
    this.round ??= this.work(now)
      // A failed round is left to the next one, which finds the same work still owed.
      .catch(() => undefined)
      .finally(() => {
        this.round = undefined;
      });
    return this.round;
  }

  /** Stops the rounds, and resolves once the round in progress, if any, has finished. */
  async stop(): Promise<void> {
    clearInterval(this.timer);
    this.timer = undefined;
    this.stopping.abort();
    await this.round;
  }

  private async work(now: Date): Promise<void> {
    await releaseLapsedBookings(this.database, now);
    await this.refunds.settle(this.stopping.signal);
    await this.payouts.settle(this.stopping.signal, now);
  }
}
