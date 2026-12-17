import type { FastifyRateLimitStore, FastifyRateLimitStoreCtor } from '@fastify/rate-limit';

import { Clock } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

/** The schema of the transport's own counters (ADR 159): the edge's, none of a context. */
export const TRANSPORT_SCHEMA = 'transport';

/**
 * One row per counted key (a bucket and who counts in it, ADR 158): the requests counted in its window, and when the window ends,
 * in milliseconds of the application's clock.
 */
export const RATE_LIMITS_DDL = `
  CREATE TABLE IF NOT EXISTS rate_limits (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    window_ends BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS rate_limits_window_ends ON rate_limits (window_ends);
`;

/** What a key stands at: the requests counted in its window and the milliseconds left of it. */
export interface RateLimitCount {
  current: number;
  ttl: number;
}

type Row = { count: number; window_ends: number | string };

/**
 * The counters of the limits requests are held to (ADR 158), kept in the database (ADR 159): every instance counts in the same rows,
 * and a restart or a deploy forgets nothing. A fixed window per key: the first request counted opens it for `windowMs`, the next ones
 * add one, and the first counted once it has ended opens the next one — in one statement, so two instances counting at once never
 * lose a request. The time is the application's clock; a window that ends further than its length from now (the clock was moved
 * back) is one that has passed. Counted on a connection of the database's own (`autonomous()`), so that a request never joins
 * another's transaction nor waits for its turn. The rows of passed windows are forgotten by `forgetPast()`, which the jobs run.
 */
export class PostgresRateLimits {
  constructor(
    private readonly database: PostgresDatabase,
    private readonly clock: Clock,
  ) {
    database.declare(TRANSPORT_SCHEMA, RATE_LIMITS_DDL);
  }

  /** Counts one request of `key` in its window of `windowMs`, and answers where the key stands. */
  async count(key: string, windowMs: number): Promise<RateLimitCount> {
    const now = this.clock().getTime();
    const [row] = await this.database.autonomous<Row>(
      `INSERT INTO rate_limits AS limits (key, count, window_ends) VALUES (?, 1, ?)
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN limits.window_ends <= ? OR limits.window_ends > ? THEN 1 ELSE limits.count + 1 END,
         window_ends = CASE WHEN limits.window_ends <= ? OR limits.window_ends > ? THEN EXCLUDED.window_ends
                            ELSE limits.window_ends END
       RETURNING count, window_ends`,
      key,
      now + windowMs,
      now,
      now + windowMs,
      now,
      now + windowMs,
    );
    return { current: row.count, ttl: Number(row.window_ends) - now };
  }

  /** Where `key` stands, without counting: nothing in a window that has passed. */
  async read(key: string, windowMs: number): Promise<RateLimitCount> {
    const now = this.clock().getTime();
    const [row] = await this.database.autonomous<Row>(
      'SELECT count, window_ends FROM rate_limits WHERE key = ? AND window_ends > ? AND window_ends <= ?',
      key,
      now,
      now + windowMs,
    );
    return row ? { current: row.count, ttl: Number(row.window_ends) - now } : { current: 0, ttl: 0 };
  }

  /** Gives back one request of `key` counted in a window that has not passed, never below none. */
  async refund(key: string, windowMs: number): Promise<RateLimitCount> {
    const now = this.clock().getTime();
    const [row] = await this.database.autonomous<Row>(
      `UPDATE rate_limits SET count = GREATEST(count - 1, 0)
       WHERE key = ? AND window_ends > ? AND window_ends <= ?
       RETURNING count, window_ends`,
      key,
      now,
      now + windowMs,
    );
    return row ? { current: row.count, ttl: Number(row.window_ends) - now } : { current: 0, ttl: 0 };
  }

  /** Forgets the keys whose window has passed; answers how many. */
  async forgetPast(): Promise<number> {
    const rows = await this.database.autonomous<{ key: string }>(
      'DELETE FROM rate_limits WHERE window_ends <= ? RETURNING key',
      this.clock().getTime(),
    );
    return rows.length;
  }

  /** The store `@fastify/rate-limit` builds itself from, counting in these rows. */
  store(): FastifyRateLimitStoreCtor {
    return rateLimitStoreOver(this);
  }
}

function rateLimitStoreOver(limits: PostgresRateLimits, prefix = ''): FastifyRateLimitStoreCtor {
  type Callback = (error: Error | null, result?: RateLimitCount) => void;
  const answer = (work: Promise<RateLimitCount>, callback: Callback) =>
    work.then(
      result => callback(null, result),
      (error: unknown) => callback(error instanceof Error ? error : new Error(String(error))),
    );
  return class PostgresRateLimitStore implements FastifyRateLimitStore {
    // Built by the library with the plugin's options, which it needs none of: the window comes with each call.
    incr(key: string, callback: Callback, timeWindow: number): void {
      answer(limits.count(prefix + key, timeWindow), callback);
    }

    read(key: string, callback: Callback, timeWindow: number): void {
      answer(limits.read(prefix + key, timeWindow), callback);
    }

    decr(key: string, callback: Callback, timeWindow: number): void {
      answer(limits.refund(prefix + key, timeWindow), callback);
    }

    // A route's own limit counts apart, under its method and URL, as the library's stores do (the plugin hands `routeInfo`).
    child(routeOptions: Parameters<FastifyRateLimitStore['child']>[0]): FastifyRateLimitStore {
      const { routeInfo } = routeOptions as { routeInfo?: { method?: string; url?: string } };
      const Child = rateLimitStoreOver(limits, `${prefix}${routeInfo ? `${routeInfo.method} ${routeInfo.url}|` : ''}`);
      return new Child({});
    }
  };
}
