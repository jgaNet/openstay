import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import type { NoticeBody, NoticeKind } from './notice';

interface NoticeRow {
  id: string;
  kind: NoticeKind;
  host_id: string;
  booking_id: string;
}

/**
 * Keeps a notice about a booking, to be sent to its host, and returns its id. Call it inside the write transaction that
 * records the booking, so that the booking and its notice are kept together or not at all.
 */
export async function recordNotice(
  db: Database,
  notice: { readonly bookingId: string; readonly hostId: string; readonly kind: NoticeKind },
  createdAt: string,
): Promise<string> {
  const id = randomUUID();
  await db.run('INSERT INTO notices (id, booking_id, host_id, kind, created_at) VALUES ($1, $2, $3, $4, $5)', [
    id,
    notice.bookingId,
    notice.hostId,
    notice.kind,
    createdAt,
  ]);
  return id;
}

/** Reads and marks the notices in the database. */
export class NoticeStore {
  constructor(private readonly db: Database) {}

  /** The notices the service has not accepted yet, the oldest first. */
  async unaccepted(): Promise<NoticeBody[]> {
    const rows = await this.db.all<NoticeRow>(
      'SELECT id, kind, host_id, booking_id FROM notices WHERE accepted_at IS NULL ORDER BY seq',
    );
    return rows.map(row => ({ id: row.id, kind: row.kind, hostId: row.host_id, bookingId: row.booking_id }));
  }

  /** Marks a notice the service accepted, so that it is not sent again. */
  async markAccepted(id: string, at: string): Promise<void> {
    await this.db.run('UPDATE notices SET accepted_at = $1 WHERE id = $2 AND accepted_at IS NULL', [at, id]);
  }
}
