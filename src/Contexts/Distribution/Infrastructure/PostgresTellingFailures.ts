import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ITellingFailures } from '@Contexts/Distribution/Application/Ports/ITellingFailures';
import { NotToldView } from '@Contexts/Distribution/Domain/Connection/ReadModels';

/** One row per booking and subject whose last telling failed; `noted` orders them, the newest failure first. */
const DDL = `
  CREATE TABLE IF NOT EXISTS channel_telling_failures (
    connection_id TEXT NOT NULL,
    booking_id TEXT NOT NULL,
    subject TEXT NOT NULL,
    reason TEXT NOT NULL,
    at TEXT NOT NULL,
    noted BIGSERIAL,
    PRIMARY KEY (connection_id, booking_id, subject)
  );
`;

/**
 * The tellings that failed, in the database (ADR 182): every process notes and reads the same rows, and a restart forgets none. A
 * reaction that fails rolls back its transaction, so each failure, and each success that clears one, is written on the database's
 * connection of its own (`autonomous()`), committed at once whatever the reaction's transaction does (as ADR 159's counters are).
 */
export class PostgresTellingFailures implements ITellingFailures {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('distribution', DDL);
  }

  async failed(connectionId: string, failure: NotToldView): Promise<void> {
    await this.database.autonomous(
      `INSERT INTO channel_telling_failures (connection_id, booking_id, subject, reason, at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (connection_id, booking_id, subject) DO UPDATE SET
         reason = EXCLUDED.reason, at = EXCLUDED.at, noted = DEFAULT`,
      connectionId,
      failure.bookingId,
      failure.subject,
      failure.reason,
      failure.at,
    );
  }

  async succeeded(connectionId: string, bookingId: string, subject: NotToldView['subject']): Promise<void> {
    await this.database.autonomous(
      'DELETE FROM channel_telling_failures WHERE connection_id = ? AND booking_id = ? AND subject = ?',
      connectionId,
      bookingId,
      subject,
    );
  }

  async of(connectionId: string): Promise<NotToldView[]> {
    const rows = await this.database.autonomous<{ booking_id: string; subject: string; reason: string; at: string }>(
      'SELECT booking_id, subject, reason, at FROM channel_telling_failures WHERE connection_id = ? ORDER BY noted DESC',
      connectionId,
    );
    return rows.map(row => ({
      bookingId: row.booking_id,
      subject: row.subject as NotToldView['subject'],
      reason: row.reason,
      at: row.at,
    }));
  }
}
