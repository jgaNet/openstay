import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { PostgresRateLimits } from './PostgresRateLimits';

describe('The requests counted against the limits, in the database (ADR 159)', () => {
  let url: string;
  let database: PostgresDatabase;
  let now: number;
  let limits: PostgresRateLimits;
  const clock = () => new Date(now);

  beforeEach(async () => {
    url = await createEphemeralUrl();
    database = await PostgresDatabase.open(url);
    now = Date.parse('2026-12-16T10:00:00Z');
    limits = new PostgresRateLimits(database, clock);
    await database.migrate();
  });
  afterEach(() => database.close());

  it('counts a key in a window that opens with its first request, and opens a new one once it has passed', async () => {
    expect(await limits.count('sign-in|ip:1', 60_000)).toEqual({ current: 1, ttl: 60_000 });
    now += 10_000;
    expect(await limits.count('sign-in|ip:1', 60_000)).toEqual({ current: 2, ttl: 50_000 });
    expect(await limits.count('sign-in|ip:2', 60_000)).toEqual({ current: 1, ttl: 60_000 });

    now += 50_000;
    expect(await limits.count('sign-in|ip:1', 60_000)).toEqual({ current: 1, ttl: 60_000 });
  });

  it('loses no request counted at once by several instances, and keeps them across a restart', async () => {
    const other = await PostgresDatabase.open(url);
    const otherLimits = new PostgresRateLimits(other, clock);
    await other.attach();
    try {
      await Promise.all(
        Array.from({ length: 20 }, (_, n) => (n % 2 ? limits : otherLimits).count('default|ip:1', 60_000)),
      );
    } finally {
      await other.close();
    }

    const restarted = await PostgresDatabase.open(url);
    try {
      const again = new PostgresRateLimits(restarted, clock);
      await restarted.migrate();
      expect(await again.count('default|ip:1', 60_000)).toEqual({ current: 21, ttl: 60_000 });
    } finally {
      await restarted.close();
    }
  });

  it('opens a new window when the clock was moved back past the one stored', async () => {
    await limits.count('default|ip:1', 60_000);
    await limits.count('default|ip:1', 60_000);
    now -= 3 * 86_400_000;
    expect(await limits.count('default|ip:1', 60_000)).toEqual({ current: 1, ttl: 60_000 });
  });

  it('reads and gives back without opening a window, never below none', async () => {
    expect(await limits.read('default|ip:1', 60_000)).toEqual({ current: 0, ttl: 0 });
    await limits.count('default|ip:1', 60_000);
    now += 1_000;
    expect(await limits.read('default|ip:1', 60_000)).toEqual({ current: 1, ttl: 59_000 });
    expect(await limits.refund('default|ip:1', 60_000)).toEqual({ current: 0, ttl: 59_000 });
    expect(await limits.refund('default|ip:1', 60_000)).toEqual({ current: 0, ttl: 59_000 });
  });

  it('forgets the keys whose window has passed, and only those', async () => {
    await limits.count('old|ip:1', 60_000);
    now += 30_000;
    await limits.count('new|ip:1', 60_000);
    now += 30_000;
    expect(await limits.forgetPast()).toBe(1);
    expect(await limits.read('new|ip:1', 60_000)).toEqual({ current: 1, ttl: 30_000 });
  });

  it('answers the library through its store, and a route’s own limit apart', async () => {
    const Store = limits.store();
    const store = new Store({});
    const incr = (on: typeof store, key: string) =>
      new Promise((resolve, reject) =>
        on.incr(key, (error, result) => (error ? reject(error) : resolve(result)), 60_000, 10),
      );
    expect(await incr(store, 'ip:1')).toEqual({ current: 1, ttl: 60_000 });
    expect(await incr(store, 'ip:1')).toEqual({ current: 2, ttl: 60_000 });
    const child = store.child({ routeInfo: { method: 'POST', url: '/x' } } as never);
    expect(await incr(child, 'ip:1')).toEqual({ current: 1, ttl: 60_000 });
  });
});
