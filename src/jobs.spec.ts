import { checkJobsInterval, Jobs } from './jobs';

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('how often the background work runs', () => {
  it('is a whole number of seconds, at least 1, and is refused otherwise', () => {
    expect(checkJobsInterval(60)).toBe(60);
    expect(checkJobsInterval(1)).toBe(1);
    expect(() => checkJobsInterval(0)).toThrow('JOBS_INTERVAL_SECONDS is a whole number of seconds, at least 1');
    expect(() => checkJobsInterval(1.5)).toThrow('JOBS_INTERVAL_SECONDS is a whole number of seconds, at least 1');
    expect(() => checkJobsInterval(Number.NaN)).toThrow(
      'JOBS_INTERVAL_SECONDS is a whole number of seconds, at least 1',
    );
  });
});

describe('the background work', () => {
  it('runs once when started, then every interval, and not at all once stopped', async () => {
    let runs = 0;
    const jobs = new Jobs(
      async () => {
        runs += 1;
      },
      0.02,
      () => undefined,
    );
    await jobs.start();
    await pause(150);
    await jobs.stop();
    expect(runs).toBeGreaterThanOrEqual(3);
    const stopped = runs;
    await pause(80);
    expect(runs).toBe(stopped);
  });

  it('starting resolves only once the run at start has finished', async () => {
    let finished = false;
    const jobs = new Jobs(
      async () => {
        await pause(50);
        finished = true;
      },
      60,
      () => undefined,
    );
    await jobs.start();
    expect(finished).toBe(true);
    await jobs.stop();
  });

  it('a nudge during a run makes exactly one more run after it, however many nudges came meanwhile', async () => {
    let runs = 0;
    let release: () => void = () => undefined;
    const jobs = new Jobs(
      () =>
        new Promise<void>(resolve => {
          runs += 1;
          release = resolve;
        }),
      3600,
      () => undefined,
    );
    await jobs.nudge();
    await pause(5);
    expect(runs).toBe(1);
    await jobs.nudge();
    await jobs.nudge();
    await jobs.nudge();
    release();
    await pause(10);
    expect(runs).toBe(2);
    release();
    await pause(10);
    expect(runs).toBe(2);
    await jobs.stop();
  });

  it('a run that throws is reported, and the next one still happens', async () => {
    const errors: unknown[] = [];
    let runs = 0;
    const failure = new Error('the store is down');
    const jobs = new Jobs(
      async () => {
        runs += 1;
        if (runs === 1) throw failure;
      },
      3600,
      error => errors.push(error),
    );
    await jobs.nudge();
    await pause(10);
    expect(errors).toEqual([failure]);
    await jobs.nudge();
    await pause(10);
    expect(runs).toBe(2);
    await jobs.stop();
  });

  it('stopping waits for the run in progress to finish', async () => {
    let finished = false;
    const jobs = new Jobs(
      async () => {
        await pause(50);
        finished = true;
      },
      3600,
      () => undefined,
    );
    await jobs.nudge();
    await jobs.stop();
    expect(finished).toBe(true);
  });
});
