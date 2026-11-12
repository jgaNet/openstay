import type { Database, Row } from '../database';
import { recordDecision } from '../audit/audit';
import { clockIso } from '../clock';
import { Refusal } from '../errors';
import { inTransaction } from '../transactions';

/** The kind of a report of a message: a message of a conversation, named by its id. Kept in its own table. */
export const MESSAGE_REPORT_KIND = 'message';

/** How an administrator closes a report: dismissed, or upheld. */
export const REPORT_OUTCOMES = ['dismissed', 'upheld'] as const;
export type ReportOutcome = (typeof REPORT_OUTCOMES)[number];

/** The longest note an administrator writes when closing a report, in characters. */
export const MAX_NOTE = 500;

/** A report as the queue lists it: open, oldest first. */
export interface QueuedReport {
  id: string;
  kind: string;
  subjectId: string;
  reporterId: string;
  reason: string;
  details: string | null;
  createdAt: string;
}

/** A report as an administrator reads it, open or closed. */
export interface ReadReport extends QueuedReport {
  status: 'open' | ReportOutcome;
  note: string | null;
  closedBy: string | null;
  closedAt: string | null;
}

/**
 * SQL: the review (of a stay or of a guest) whose id the expression gives is not upheld. An upheld review is removed from every
 * read: nothing is stored for it beyond its report, which says it was upheld (request 65).
 */
export const REVIEW_NOT_UPHELD = (reviewId: string) =>
  `NOT EXISTS (SELECT 1 FROM reports u WHERE u.kind = 'review' AND u.target_id = ${reviewId} AND u.outcome = 'upheld')`;

/**
 * SQL: the message whose id the expression gives is not upheld. An upheld message is hidden from both parties of its conversation
 * (request 65).
 */
export const MESSAGE_NOT_UPHELD = (messageId: string) =>
  `NOT EXISTS (SELECT 1 FROM message_reports u WHERE u.message_id = ${messageId} AND u.outcome = 'upheld')`;

/**
 * Every report, of a message and of a review or a listing, as one set of rows. Message reports live in `message_reports`, which
 * names the message as `message_id`; the others live in `reports`, which names what is reported as `target_id`. Both keep their
 * close the same way: `closed_at`, `outcome`, `note` and `closed_by`, all set together when an administrator closes the report.
 */
export const ALL_REPORTS = `(
  SELECT id, '${MESSAGE_REPORT_KIND}' AS kind, message_id AS subject_id, reporter_id, reason,
         CAST(NULL AS TEXT) AS details, created_at, closed_at, outcome, note, closed_by
    FROM message_reports
  UNION ALL
  SELECT id, kind, target_id AS subject_id, reporter_id, reason,
         details, created_at, closed_at, outcome, note, closed_by
    FROM reports
)`;

/**
 * The moderation queue (request 64): the open reports of messages, reviews and listings, which administrators go through, oldest
 * first, and close one by one. Closing a report closes every open report on the same subject the same way, with the same note: one
 * decision per subject. Closing does nothing else: what upholding does to the subject comes with request 65.
 */
export class ModerationQueue {
  constructor(private readonly database: Database) {}

  /** The open reports, oldest first (ties broken by id, so the order is the same on every read). */
  async open(): Promise<QueuedReport[]> {
    const rows = await this.database
      .prepare(
        `SELECT r.id, r.kind, r.subject_id, r.reporter_id, r.reason, r.details, r.created_at
           FROM ${ALL_REPORTS} r
          WHERE r.closed_at IS NULL
          ORDER BY r.created_at, r.id`,
      )
      .all();
    return rows.map(queued);
  }

  /** The report of the id, open or closed, as an administrator reads it. Answers `undefined` when there is no such report. */
  async get(id: string): Promise<ReadReport | undefined> {
    const row = await this.database
      .prepare(
        `SELECT r.id, r.kind, r.subject_id, r.reporter_id, r.reason, r.details, r.created_at,
                r.closed_at, r.outcome, r.note, r.closed_by
           FROM ${ALL_REPORTS} r
          WHERE r.id = ?`,
      )
      .get(id);
    return row === undefined ? undefined : read(row);
  }

  /**
   * Closes the report of the id as `outcome` with `note`, as `closedBy`, and answers the report as it now reads. Every other open
   * report on the same subject is closed in the same way, in the same transaction. A report that does not exist is a 404; one that
   * is already closed is a 409, whatever its outcome. The transaction takes the database's write lock before it reads, so of two
   * administrators closing the same report at the same moment, one is answered and the other is refused.
   */
  async close(id: string, closedBy: string, outcome: ReportOutcome, note: string): Promise<ReadReport> {
    return inTransaction(this.database, async () => {
      const report = await this.get(id);
      if (report === undefined) {
        throw new Refusal(404, 'there is no such report');
      }
      if (report.closedAt !== null) {
        throw new Refusal(409, 'a report is closed once');
      }
      const closedAt = clockIso();
      if (report.kind === MESSAGE_REPORT_KIND) {
        await this.database
          .prepare(
            `UPDATE message_reports SET closed_at = ?, outcome = ?, note = ?, closed_by = ?
              WHERE message_id = ? AND closed_at IS NULL`,
          )
          .run(closedAt, outcome, note, closedBy, report.subjectId);
      } else {
        await this.database
          .prepare(
            `UPDATE reports SET closed_at = ?, outcome = ?, note = ?, closed_by = ?
              WHERE kind = ? AND target_id = ? AND closed_at IS NULL`,
          )
          .run(closedAt, outcome, note, closedBy, report.kind, report.subjectId);
      }
      // One decision, one entry, however many open reports on the subject it closed (request 67).
      await recordDecision(this.database, {
        at: closedAt,
        adminId: closedBy,
        action: outcome === 'dismissed' ? 'report-dismissed' : 'report-upheld',
        subjectId: report.subjectId,
        note,
      });
      return (await this.get(id))!;
    });
  }
}

function queued(row: Row): QueuedReport {
  return {
    id: row.id as string,
    kind: row.kind as string,
    subjectId: row.subject_id as string,
    reporterId: row.reporter_id as string,
    reason: row.reason as string,
    details: (row.details as string | null) ?? null,
    createdAt: row.created_at as string,
  };
}

function read(row: Row): ReadReport {
  const closedAt = (row.closed_at as string | null) ?? null;
  return {
    ...queued(row),
    status: closedAt === null ? 'open' : (row.outcome as ReportOutcome),
    note: (row.note as string | null) ?? null,
    closedBy: (row.closed_by as string | null) ?? null,
    closedAt,
  };
}
