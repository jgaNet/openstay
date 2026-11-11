/** The seconds between two runs of the background work, until the application says otherwise: a minute. */
export const DEFAULT_JOBS_INTERVAL_SECONDS = 60;

/** Checks how often the background work runs: a whole number of seconds, at least 1. Returns it. */
export function checkJobsInterval(seconds: number): number {
  if (!Number.isSafeInteger(seconds) || seconds < 1) {
    throw new Error('JOBS_INTERVAL_SECONDS is a whole number of seconds, at least 1');
  }
  return seconds;
}

/**
 * Runs the background work: once when started, then every `intervalSeconds`, and whenever `nudge` is called. A run never
 * overlaps another: a nudge during a run makes one more run after it, however many nudges came meanwhile. A run that throws
 * is reported to `onError` and the next one still happens. `stop` ends the timer and waits for a run in progress.
 */
export class Jobs {
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private again = false;
  private stopped = false;

  constructor(
    private readonly work: () => Promise<void>,
    private readonly intervalSeconds: number,
    private readonly onError: (error: unknown) => void,
  ) {}

  /** Starts the timer, and resolves once the run at start has finished: the application is not ready before its work has run. */
  async start(): Promise<void> {
    this.timer = setInterval(() => this.nudge(), this.intervalSeconds * 1000);
    await this.nudge();
    await this.running;
  }

  async nudge(): Promise<void> {
    if (this.stopped) {
      return;
    }
    if (this.running !== undefined) {
      this.again = true;
      return;
    }
    this.running = this.drain();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer !== undefined) {
      clearInterval(this.timer);
    }
    await this.running;
  }

  private async drain(): Promise<void> {
    // Yields first, so the run is recorded as running before it can finish and clear that record.
    await Promise.resolve();
    try {
      do {
        this.again = false;
        try {
          await this.work();
        } catch (error) {
          this.onError(error);
        }
      } while (this.again && !this.stopped);
    } finally {
      this.running = undefined;
    }
  }
}
