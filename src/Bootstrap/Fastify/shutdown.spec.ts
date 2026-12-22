import { shutdownOn } from './shutdown';

describe('The shutdown on a signal (ADR 200)', () => {
  const app = (stop: () => Promise<void> = () => Promise.resolve()) => {
    const steps: string[] = [];
    return {
      steps,
      app: {
        beginStopping: () => steps.push('stopping'),
        stop: async () => {
          steps.push('closing');
          await stop();
          steps.push('closed');
        },
      },
    };
  };
  const options = (exits: number[], drainMs = 20, forceAfterMs = 1000) => ({
    drainMs,
    forceAfterMs,
    exit: (code: number) => void exits.push(code),
    log: () => undefined,
  });

  it('says it stops at once, keeps answering while the requests move elsewhere, then closes and ends with 0', async () => {
    const { app: stoppable, steps } = app();
    const exits: number[] = [];
    const shutdown = shutdownOn(stoppable, options(exits, 50));

    const started = Date.now();
    const done = shutdown('SIGTERM');
    expect(steps).toEqual(['stopping']);
    await done;

    expect(Date.now() - started).toBeGreaterThanOrEqual(45);
    expect(steps).toEqual(['stopping', 'closing', 'closed']);
    expect(exits).toEqual([0]);
  });

  it('stops once, however many signals come', async () => {
    const { app: stoppable, steps } = app();
    const exits: number[] = [];
    const shutdown = shutdownOn(stoppable, options(exits));

    await Promise.all([shutdown('SIGTERM'), shutdown('SIGTERM'), shutdown('SIGINT')]);

    expect(steps).toEqual(['stopping', 'closing', 'closed']);
    expect(exits).toEqual([0]);
  });

  it('ends with 1 when the close fails', async () => {
    const { app: stoppable } = app(() => Promise.reject(new Error('cannot close')));
    const exits: number[] = [];

    await shutdownOn(stoppable, options(exits))('SIGTERM');

    expect(exits).toEqual([1]);
  });

  it('ends with 1 when the close outlasts its time', async () => {
    const { app: stoppable } = app(() => new Promise(() => undefined));
    const exits: number[] = [];

    void shutdownOn(stoppable, options(exits, 0, 100))('SIGTERM');
    await new Promise(resolve => setTimeout(resolve, 200));

    expect(exits).toEqual([1]);
  });
});
