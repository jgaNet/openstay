import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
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
export function recordNotice(
  db: DatabaseSync,
  notice: { readonly bookingId: string; readonly hostId: string; readonly kind: NoticeKind },
  createdAt: string,
): string {
  const id = randomUUID();
  db.prepare('INSERT INTO notices (id, booking_id, host_id, kind, created_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    notice.bookingId,
    notice.hostId,
    notice.kind,
    createdAt,
  );
  return id;
}

/** Reads and marks the notices in the database. */
export class NoticeStore {
  constructor(private readonly db: DatabaseSync) {}

  /** The notices the service has not accepted yet, the oldest first. */
  unaccepted(): NoticeBody[] {
    const rows = this.db
      .prepare('SELECT id, kind, host_id, booking_id FROM notices WHERE accepted_at IS NULL ORDER BY seq')
      .all() as unknown as NoticeRow[];
    return rows.map(row => ({ id: row.id, kind: row.kind, hostId: row.host_id, bookingId: row.booking_id }));
  }

  /** Marks a notice the service accepted, so that it is not sent again. */
  markAccepted(id: string, at: string): void {
    this.db.prepare('UPDATE notices SET accepted_at = ? WHERE id = ? AND accepted_at IS NULL').run(at, id);
  }
}
