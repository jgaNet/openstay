import { v4 as uuid } from 'uuid';
import { Database } from '../database';

export type NoticeKind = 'booking-confirmed' | 'booking-requested';

/** What is posted to the notification service. */
export interface Notice {
  id: string;
  kind: NoticeKind;
  hostId: string;
  bookingId: string;
}

/** How long the service has to answer an attempt before it counts as failed. */
export const ATTEMPT_TIMEOUT_MS = 2000;
/**
 * While an attempt runs, its notice is not due: no other sender (another server on the same file) takes it.
 * Longer than an attempt can last, so a sender that crashed mid-attempt leaves it due again soon after.
 */
const LEASE_MS = ATTEMPT_TIMEOUT_MS + 1000;
/** The wait before the n-th retry (n from 1): within a second of the first failure, never more than 4s. */
export const retryDelayMs = (failures: number) => Math.min(500 * 2 ** (failures - 1), 4000);
/** How often a sender looks for due notices, besides being woken when one is recorded. */
const POLL_MS = 200;

/**
 * Records the notice telling the host of a new booking. Called in the transaction that records the booking,
 * so a booking is recorded with its notice or not at all; a booking has one notice, whatever happens after.
 */
export function recordNotice(db: Database, bookingId: string, hostId: string, kind: NoticeKind, now: Date): void {
  db.prepare(
    `INSERT INTO notices (id, booking_id, kind, host_id, created_at, next_attempt_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (booking_id) DO NOTHING`,
  ).run(uuid(), bookingId, kind, hostId, now.toISOString(), now.getTime());
}

interface NoticeRow {
  id: string;
  booking_id: string;
  kind: NoticeKind;
  host_id: string;
  attempts: number;
}

/**
 * Sends the notices kept in the database to `url` until each is accepted with a 2xx, retrying failed ones
 * (an error status, no answer within 2s, no connection) with the same body. Notices are taken under a lease,
 * so servers sharing the file do not send the same one at once; after a crash, the lease runs out and the
 * notice is sent again, under the same id.
 */
export class NoticeSender {
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;
  private sweeping = false;
  private again = false;
  private readonly inFlight = new Set<Promise<void>>();
  private readonly stopping = new AbortController();

  constructor(
    private readonly db: Database,
    private readonly url: string,
  ) {}

  start(): void {
    this.wake();
  }

  /** Looks for due notices now, as when one has just been recorded. */
  wake(): void {
    if (this.stopped) return;
    if (this.sweeping) {
      this.again = true;
      return;
    }
    clearTimeout(this.timer);
    this.sweeping = true;
    try {
      do {
        this.again = false;
        for (const row of this.takeDue()) this.track(this.attempt(row));
      } while (this.again && !this.stopped);
    } catch {
      // The database is busy or closing: the next sweep tries again.
    } finally {
      this.sweeping = false;
    }
    if (!this.stopped) this.timer = setTimeout(() => this.wake(), POLL_MS);
  }

  /** Stops sending; an attempt cut short is left due, to be sent again. */
  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    this.stopping.abort();
    await Promise.allSettled([...this.inFlight]);
  }

  private track(attempt: Promise<void>) {
    this.inFlight.add(attempt);
    void attempt.finally(() => this.inFlight.delete(attempt));
  }

  /** The due notices, each leased to this sender, in one write transaction. */
  private takeDue(): NoticeRow[] {
    const now = Date.now();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const rows = this.db
        .prepare(
          `SELECT id, booking_id, kind, host_id, attempts FROM notices
           WHERE accepted_at IS NULL AND next_attempt_at <= ? ORDER BY next_attempt_at LIMIT 100`,
        )
        .all(now) as unknown as NoticeRow[];
      const lease = this.db.prepare('UPDATE notices SET next_attempt_at = ? WHERE id = ?');
      for (const row of rows) lease.run(now + LEASE_MS, row.id);
      this.db.exec('COMMIT');
      return rows;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private async attempt(row: NoticeRow): Promise<void> {
    const notice: Notice = { id: row.id, kind: row.kind, hostId: row.host_id, bookingId: row.booking_id };
    let accepted = false;
    try {
      const response = await fetch(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(notice),
        signal: AbortSignal.any([AbortSignal.timeout(ATTEMPT_TIMEOUT_MS), this.stopping.signal]),
      });
      await response.arrayBuffer().catch(() => undefined);
      accepted = response.status >= 200 && response.status < 300;
    } catch {
      // Refused, unreachable or too slow: a failure like an error status.
    }
    if (this.stopped && !accepted) return;
    try {
      if (accepted) {
        this.db
          .prepare('UPDATE notices SET accepted_at = ?, attempts = attempts + 1 WHERE id = ?')
          .run(new Date().toISOString(), row.id);
      } else {
        const failures = row.attempts + 1;
        const retryAt = Date.now() + retryDelayMs(failures);
        this.db
          .prepare('UPDATE notices SET attempts = ?, next_attempt_at = ? WHERE id = ? AND accepted_at IS NULL')
          .run(failures, retryAt, row.id);
        if (!this.stopped) {
          const timer = setTimeout(() => this.wake(), retryDelayMs(failures));
          timer.unref();
        }
      }
    } catch {
      // The database is closing: the lease runs out and the notice is sent again.
    }
  }
}
