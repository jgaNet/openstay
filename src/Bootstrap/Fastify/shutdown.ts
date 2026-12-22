/** What the shutdown stops: the application, which says it stops before it closes. */
export interface Stoppable {
  beginStopping(): void;
  stop(): Promise<void>;
}

export interface ShutdownOptions {
  /**
   * How long the process keeps answering after the signal, its readiness saying 503, before it closes: the time the orchestrator
   * takes to stop sending it requests.
   */
  drainMs: number;
  /** How long the close may take before the process ends anyway: below the orchestrator's grace period. */
  forceAfterMs: number;
  exit: (code: number) => void;
  log: (message: string, error?: unknown) => void;
}

/**
 * Stops the application on the orchestrator's signal (ADR 200), once, however many signals come: it says it stops (its readiness
 * answers 503), keeps answering for `drainMs`, then closes — no new request, the requests in flight answered, the timers stopped,
 * the write transactions under way ended, the database closed — and ends with 0; with 1 if the close fails or outlasts
 * `forceAfterMs`.
 */
export function shutdownOn(app: Stoppable, options: ShutdownOptions): (signal: string) => Promise<void> {
  let stopping: Promise<void> | undefined;
  return signal => {
    stopping ??= (async () => {
      options.log(`${signal} received: stopping`);
      app.beginStopping();
      const forced = setTimeout(() => {
        options.log('The application did not stop in time: ending now');
        options.exit(1);
      }, options.forceAfterMs);
      forced.unref?.();
      try {
        await new Promise(resolve => setTimeout(resolve, options.drainMs));
        await app.stop();
        clearTimeout(forced);
        options.log('Stopped');
        options.exit(0);
      } catch (error) {
        clearTimeout(forced);
        options.log('The application could not stop cleanly', error);
        options.exit(1);
      }
    })();
    return stopping;
  };
}
