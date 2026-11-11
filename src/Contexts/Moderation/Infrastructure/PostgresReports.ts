import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IReportQueries } from '@Contexts/Moderation/Domain/Report/Ports/IReportQueries';
import { IReportRepository } from '@Contexts/Moderation/Domain/Report/Ports/IReportRepository';
import { Report } from '@Contexts/Moderation/Domain/Report/Report';
import { ReportSnapshot, ReportSubject } from '@Contexts/Moderation/Domain/Report/DTOs';
import { ReportReadModel } from '@Contexts/Moderation/Domain/Report/ReportReadModels';

/**
 * One row a report. A message report fills the message columns, a review report the review ones; `kind` says which. The first
 * statements are for a table made before reviews were reported: they add what is new and let the message columns stay empty.
 */
export const REPORTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS reports (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    message_id TEXT,
    conversation_id TEXT,
    sender_id TEXT,
    reporter_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    reported_at TEXT NOT NULL,
    status TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  ALTER TABLE reports ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'message';
  ALTER TABLE reports ADD COLUMN IF NOT EXISTS review_id TEXT;
  ALTER TABLE reports ADD COLUMN IF NOT EXISTS review_kind TEXT;
  ALTER TABLE reports ADD COLUMN IF NOT EXISTS booking_id TEXT;
  ALTER TABLE reports ADD COLUMN IF NOT EXISTS review_author_id TEXT;
  ALTER TABLE reports ALTER COLUMN message_id DROP NOT NULL;
  ALTER TABLE reports ALTER COLUMN conversation_id DROP NOT NULL;
  ALTER TABLE reports ALTER COLUMN sender_id DROP NOT NULL;
`;

type ReportRow = {
  id: string;
  kind: 'message' | 'review';
  message_id: string | null;
  conversation_id: string | null;
  sender_id: string | null;
  review_id: string | null;
  review_kind: 'stay' | 'guest' | null;
  booking_id: string | null;
  review_author_id: string | null;
  reporter_id: string;
  reason: string;
  reported_at: string;
  status: 'OPEN';
  version: number;
};

/** The reports in the database, written at version 0 and stored at 1. */
export class PostgresReports implements IReportRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('moderation', REPORTS_SCHEMA);
  }

  async findById(id: string): Promise<Report | null> {
    const row = await this.row(id);
    return row ? Report.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(report: Report): Promise<IResult<undefined>> {
    const s = report.toSnapshot();
    try {
      if (report.version !== 0) {
        return Result.fail(new ConcurrencyConflictException('Moderation', 'A report is not changed yet', { id: s.id }));
      }
      const changes = await this.database.run(
        'INSERT INTO reports (id, kind, message_id, conversation_id, sender_id, review_id, review_kind, booking_id, review_author_id, reporter_id, reason, reported_at, status, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1) ON CONFLICT (id) DO NOTHING',
        s.id,
        ...columnsOf(s),
        s.reporterId,
        s.reason,
        s.reportedAt,
        s.status,
      );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Moderation', 'A report was made under this write', { id: s.id }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }

  private row(id: string) {
    return this.database.get<ReportRow>('SELECT * FROM reports WHERE id = ?', id);
  }
}

/** What an administrator reads of the reports, over the same table. */
export class PostgresReportQueries implements IReportQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async read(id: string): Promise<ReportReadModel | null> {
    const row = await this.database.get<ReportRow>('SELECT * FROM reports WHERE id = ?', id);
    if (!row) return null;
    const common = {
      id: row.id,
      reporterId: row.reporter_id,
      reason: row.reason,
      reportedAt: row.reported_at,
      status: row.status,
    };
    if (row.kind === 'review') {
      return {
        ...common,
        kind: 'review',
        reviewId: row.review_id ?? '',
        reviewKind: row.review_kind ?? 'stay',
        bookingId: row.booking_id ?? '',
      };
    }
    return { ...common, kind: 'message', messageId: row.message_id ?? '' };
  }
}

/** The subject's columns, kind first, in the order the INSERT names them: the message ones, then the review ones. */
function columnsOf(s: ReportSnapshot): (string | null)[] {
  const subject: ReportSubject = s;
  if (subject.kind === 'review') {
    return [subject.kind, null, null, null, subject.reviewId, subject.reviewKind, subject.bookingId, subject.authorId];
  }
  return [subject.kind, subject.messageId, subject.conversationId, subject.senderId, null, null, null, null];
}

function toSnapshot(row: ReportRow): ReportSnapshot {
  const common = {
    id: row.id,
    reporterId: row.reporter_id,
    reason: row.reason,
    reportedAt: row.reported_at,
    status: row.status,
    version: row.version,
  };
  if (row.kind === 'review') {
    return {
      ...common,
      kind: 'review',
      reviewId: row.review_id ?? '',
      reviewKind: row.review_kind ?? 'stay',
      bookingId: row.booking_id ?? '',
      authorId: row.review_author_id ?? '',
    };
  }
  return {
    ...common,
    kind: 'message',
    messageId: row.message_id ?? '',
    conversationId: row.conversation_id ?? '',
    senderId: row.sender_id ?? '',
  };
}
