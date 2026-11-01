import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';
import { SqliteUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/SqliteUnitOfWork';

import { Delivery, DeliverySnapshot } from '@Contexts/Notifications/Domain/Delivery/Delivery';
import { IDeliveryRepository } from '@Contexts/Notifications/Domain/Delivery/Ports/IDeliveryRepository';

interface DeliveryRow {
  id: string;
  kind: string;
  host_id: string;
  booking_id: string;
  owed_at: string;
  attempts: number;
  next_attempt_at: string | null;
  accepted_at: string | null;
  version: number;
}

function toSnapshot(row: DeliveryRow): DeliverySnapshot {
  return {
    id: row.id,
    kind: row.kind,
    hostId: row.host_id,
    bookingId: row.booking_id,
    owedAt: row.owed_at,
    attempts: row.attempts,
    nextAttemptAt: row.next_attempt_at,
    acceptedAt: row.accepted_at,
    version: row.version,
  };
}

/**
 * The deliveries in the application's SQLite file (ADR 2), saved in the unit of work's transaction with
 * the facts they record. A booking has one row at most (UNIQUE booking_id): a second notice for it is
 * refused at commit. A save is an INSERT for a new delivery, an UPDATE ... WHERE version = ? otherwise.
 */
export class SqliteDeliveryRepository implements IDeliveryRepository {
  constructor(private readonly source: SqliteDataSource) {
    source.database.exec(
      `CREATE TABLE IF NOT EXISTS notice_deliveries (
         id TEXT PRIMARY KEY, kind TEXT NOT NULL, host_id TEXT NOT NULL, booking_id TEXT NOT NULL UNIQUE,
         owed_at TEXT NOT NULL, attempts INTEGER NOT NULL, next_attempt_at TEXT, accepted_at TEXT,
         version INTEGER NOT NULL)`,
    );
  }

  async findById(id: string): Promise<Delivery | null> {
    return this.one('SELECT * FROM notice_deliveries WHERE id = ?', id);
  }

  async findByBooking(bookingId: string): Promise<Delivery | null> {
    return this.one('SELECT * FROM notice_deliveries WHERE booking_id = ?', bookingId);
  }

  async dueAt(at: Date): Promise<Delivery[]> {
    const rows = this.source.database
      .prepare(
        `SELECT * FROM notice_deliveries
         WHERE accepted_at IS NULL AND next_attempt_at IS NOT NULL AND next_attempt_at <= ?
         ORDER BY owed_at`,
      )
      .all(at.toISOString()) as unknown as DeliveryRow[];
    return rows.map(row => Delivery.fromSnapshot(toSnapshot(row)));
  }

  async save(delivery: Delivery): Promise<IResult<void>> {
    const s = delivery.toSnapshot();
    const stored = this.source.database.prepare('SELECT version FROM notice_deliveries WHERE id = ?').get(s.id) as
      { version: number } | undefined;
    if ((stored?.version ?? 0) !== s.version) {
      return Result.fail(
        new ConcurrencyConflictException('Notifications', 'The delivery changed since it was read', { id: s.id }),
      );
    }
    SqliteUnitOfWork.write(this.source, database => {
      const changes =
        s.version === 0
          ? database
              .prepare(
                `INSERT INTO notice_deliveries (id, kind, host_id, booking_id, owed_at, attempts, next_attempt_at,
                   accepted_at, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
              )
              .run(s.id, s.kind, s.hostId, s.bookingId, s.owedAt, s.attempts, s.nextAttemptAt, s.acceptedAt).changes
          : database
              .prepare(
                `UPDATE notice_deliveries SET attempts = ?, next_attempt_at = ?, accepted_at = ?, version = version + 1
                 WHERE id = ? AND version = ?`,
              )
              .run(s.attempts, s.nextAttemptAt, s.acceptedAt, s.id, s.version).changes;
      if (changes !== 1) throw new Error(`Delivery ${s.id} changed since it was read`);
    });
    return Result.ok();
  }

  private one(sql: string, key: string): Delivery | null {
    const row = this.source.database.prepare(sql).get(key) as DeliveryRow | undefined;
    return row ? Delivery.fromSnapshot(toSnapshot(row)) : null;
  }
}
