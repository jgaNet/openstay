import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { IDeliveries } from '@Contexts/Notifications/Application/Ports/IDeliveries';
import { Delivery, DeliverySnapshot } from '@Contexts/Notifications/Domain/Delivery/Delivery';
import { NoticeKind } from '@Contexts/Notifications/Domain/Delivery/Notice';

type DeliveryRow = {
  id: string;
  kind: NoticeKind;
  host_id: string;
  booking_id: string;
  attempts: number;
  last_attempt_at: string | null;
  next_attempt_at: string;
  accepted_at: string | null;
  created_at: string;
  version: number;
};

const COLUMNS = `id, kind, host_id, booking_id, attempts, last_attempt_at, next_attempt_at, accepted_at, created_at, version`;

/**
 * The deliveries in the application's database: one row per notice, saved over the version it was read at (ADR 11). The
 * notices not yet accepted are found by their next attempt's time, through a partial index that holds only those.
 */
export class PostgresDeliveries implements IDeliveries {
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS notifications',
      `CREATE TABLE IF NOT EXISTS notifications.deliveries (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        host_id TEXT NOT NULL,
        booking_id TEXT NOT NULL,
        attempts INTEGER NOT NULL,
        last_attempt_at TEXT,
        next_attempt_at TEXT NOT NULL,
        accepted_at TEXT,
        created_at TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1
      )`,
      'CREATE INDEX IF NOT EXISTS deliveries_owed ON notifications.deliveries (next_attempt_at) WHERE accepted_at IS NULL',
      'CREATE UNIQUE INDEX IF NOT EXISTS deliveries_one_per_booking ON notifications.deliveries (booking_id)',
    );
  }

  async save(delivery: Delivery): Promise<IResult<unknown>> {
    const s: DeliverySnapshot = delivery.toSnapshot();
    if (s.version === 0) {
      await this.database.query(
        `INSERT INTO notifications.deliveries (${COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          s.id,
          s.kind,
          s.hostId,
          s.bookingId,
          s.attempts,
          s.lastAttemptAt,
          s.nextAttemptAt,
          s.acceptedAt,
          s.createdAt,
          s.version + 1,
        ],
      );
      return Result.ok();
    }

    const updated = await this.database.query(
      `UPDATE notifications.deliveries SET attempts = $1, last_attempt_at = $2, next_attempt_at = $3, accepted_at = $4, version = $5
       WHERE id = $6 AND version = $7`,
      [s.attempts, s.lastAttemptAt, s.nextAttemptAt, s.acceptedAt, s.version + 1, s.id, s.version],
    );
    if (updated.rowCount === 0) {
      return Result.fail(new ConcurrencyConflictException('Delivery', 'The notice changed since it was read'));
    }
    return Result.ok();
  }

  async hasNoticeFor(bookingId: string): Promise<boolean> {
    const { rows } = await this.database.query('SELECT 1 FROM notifications.deliveries WHERE booking_id = $1 LIMIT 1', [
      bookingId,
    ]);
    return rows.length > 0;
  }

  async findDueBefore(at: string): Promise<Delivery[]> {
    const { rows } = await this.database.query<DeliveryRow>(
      `SELECT ${COLUMNS} FROM notifications.deliveries WHERE accepted_at IS NULL AND next_attempt_at COLLATE "C" <= $1
       ORDER BY next_attempt_at COLLATE "C", id COLLATE "C"`,
      [at],
    );
    return rows.map(row =>
      Delivery.fromSnapshot({
        id: row.id,
        kind: row.kind,
        hostId: row.host_id,
        bookingId: row.booking_id,
        attempts: row.attempts,
        lastAttemptAt: row.last_attempt_at,
        nextAttemptAt: row.next_attempt_at,
        acceptedAt: row.accepted_at,
        createdAt: row.created_at,
        version: row.version,
      }),
    );
  }
}
