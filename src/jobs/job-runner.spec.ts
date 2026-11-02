import { JobRunner } from './job-runner';

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('the job runner', () => {
  it('runs the jobs in order, and passes a job that fails to the report, and the jobs after it still run', async () => {
    const order: string[] = [];
    const reported: unknown[] = [];
    const failure = new Error('the provider did not answer');
    const runner = new JobRunner(
      [
        () => void order.push('first'),
        () => {
          order.push('second');
          throw failure;
        },
        async () => {
          await pause(1);
          order.push('third');
        },
      ],
      60_000,
      error => reported.push(error),
    );

    await runner.run();
    await runner.stop();

    expect(order).toEqual(['first', 'second', 'third']);
    expect(reported).toEqual([failure]);
  });

  it('does not begin a run while another is going: it answers the run in progress', async () => {
    let calls = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>(resolve => (release = resolve));
    const runner = new JobRunner(
      [
        async () => {
          calls++;
          await gate;
        },
      ],
      60_000,
      () => undefined,
    );

    const first = runner.run();
    const second = runner.run();
    expect(second).toBe(first);
    release();
    await first;
    await runner.run();
    await runner.stop();

    expect(calls).toBe(2);
  });

  it('runs at once when started, then every interval, and not at all once stopped', async () => {
    let calls = 0;
    const runner = new JobRunner([() => void calls++], 10, () => undefined);

    runner.start();
    await pause(55);
    await runner.stop();
    const atStop = calls;

    expect(atStop).toBeGreaterThanOrEqual(3);
    await pause(40);
    expect(calls).toBe(atStop);
    await runner.run();
    expect(calls).toBe(atStop);
  });

  it('waits for a run in progress when stopped, so that no job is still running after it', async () => {
    let finished = false;
    const runner = new JobRunner(
      [
        async () => {
          await pause(20);
          finished = true;
        },
      ],
      60_000,
      () => undefined,
    );

    void runner.run();
    await runner.stop();

    expect(finished).toBe(true);
  });
});
