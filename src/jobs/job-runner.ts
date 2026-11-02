/** A piece of work nobody asks for, run by the runner: a lapse, a payout, a retry. */
export type Job = () => void | Promise<void>;

/**
 * Runs `jobs` in order, once at once when it starts and then every `intervalMs` milliseconds until it stops. A run does not
 * begin while another is still going, so a slow job delays the next run rather than overlapping it. A job that fails is
 * passed to `report`, and the jobs after it still run.
 */
export class JobRunner {
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;

  constructor(
    private readonly jobs: readonly Job[],
    private readonly intervalMs: number,
    private readonly report: (error: unknown) => void,
  ) {}

  /** Starts running the jobs every interval, and runs them now. Does nothing once started or stopped. */
  start(): void {
    if (this.timer !== undefined || this.stopped) {
      return;
    }
    this.timer = setInterval(() => void this.run(), this.intervalMs);
    void this.run();
  }

  /** Runs the jobs once, now, unless a run is going: then it answers that run, which is the one that counts. */
  run(): Promise<void> {
    if (this.stopped) {
      return Promise.resolve();
    }
    if (this.running === undefined) {
      this.running = this.runAll().finally(() => {
        this.running = undefined;
      });
    }
    return this.running;
  }

  /** Stops running the jobs, and waits for a run in progress to end. */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    await this.running;
  }

  private async runAll(): Promise<void> {
    for (const job of this.jobs) {
      try {
        await job();
      } catch (error) {
        this.report(error);
      }
    }
  }
}
