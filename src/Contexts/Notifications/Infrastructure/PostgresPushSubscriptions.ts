import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  PushSubscription,
  PushSubscriptionSnapshot,
} from '@Contexts/Notifications/Domain/PushSubscription/PushSubscription';
import { IPushSubscriptionRepository } from '@Contexts/Notifications/Domain/PushSubscription/Ports/IPushSubscriptionRepository';

/**
 * One row per subscription, ended ones kept with the time they ended (ADR 128). An endpoint has at most one standing subscription
 * (the partial unique index): two pages that subscribe one device at the same moment both find none, and storage lets only one in;
 * the other is a conflict, re-run on what the first wrote.
 */
export const PUSH_SUBSCRIPTIONS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    account_id TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    subscribed_at TEXT NOT NULL,
    ended_at TEXT,
    version INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_standing ON push_subscriptions (endpoint) WHERE ended_at IS NULL;
  CREATE INDEX IF NOT EXISTS push_subscriptions_by_account ON push_subscriptions (account_id) WHERE ended_at IS NULL;
`;

export type PushSubscriptionRow = {
  id: string;
  account_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  subscribed_at: string;
  ended_at: string | null;
  version: number;
};

const COLUMNS = 'id, account_id, endpoint, p256dh, auth, subscribed_at, ended_at, version';

/** The subscriptions in the database, saved under the optimistic-concurrency check (ADR 8). */
export class PostgresPushSubscriptions implements IPushSubscriptionRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('notifications', PUSH_SUBSCRIPTIONS_SCHEMA);
  }

  async findById(id: string): Promise<PushSubscription | null> {
    const row = await this.database.get<PushSubscriptionRow>(
      `SELECT ${COLUMNS} FROM push_subscriptions WHERE id = ?`,
      id,
    );
    return row ? PushSubscription.fromSnapshot(toSnapshot(row)) : null;
  }

  async findStandingByEndpoint(endpoint: string): Promise<PushSubscription | null> {
    const row = await this.database.get<PushSubscriptionRow>(
      `SELECT ${COLUMNS} FROM push_subscriptions WHERE endpoint = ? AND ended_at IS NULL`,
      endpoint,
    );
    return row ? PushSubscription.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(subscription: PushSubscription): Promise<IResult<undefined>> {
    const s = subscription.toSnapshot();
    try {
      if (subscription.version === 0) {
        const changes = await this.database.run(
          `INSERT INTO push_subscriptions (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, 1) ON CONFLICT DO NOTHING`,
          s.id,
          s.accountId,
          s.endpoint,
          s.p256dh,
          s.auth,
          s.subscribedAt,
          s.endedAt,
        );
        return changes === 0 ? conflict(s) : Result.ok();
      }

      const changes = await this.database.run(
        'UPDATE push_subscriptions SET ended_at = ?, version = ? WHERE id = ? AND version = ?',
        s.endedAt,
        subscription.version + 1,
        s.id,
        subscription.version,
      );
      return changes === 0 ? conflict(s) : Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

function conflict(s: PushSubscriptionSnapshot): IResult<undefined> {
  return Result.fail(
    new ConcurrencyConflictException('Notifications', 'The push subscription changed under this write', { id: s.id }),
  );
}

function toSnapshot(row: PushSubscriptionRow): PushSubscriptionSnapshot {
  return {
    id: row.id,
    accountId: row.account_id,
    endpoint: row.endpoint,
    p256dh: row.p256dh,
    auth: row.auth,
    subscribedAt: row.subscribed_at,
    endedAt: row.ended_at,
    version: row.version,
  };
}
