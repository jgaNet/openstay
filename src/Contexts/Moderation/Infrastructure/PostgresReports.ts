import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IReportQueries } from '@Contexts/Moderation/Domain/Report/Ports/IReportQueries';
import { IReportRepository } from '@Contexts/Moderation/Domain/Report/Ports/IReportRepository';
import { Report } from '@Contexts/Moderation/Domain/Report/Report';
import { ReportSnapshot } from '@Contexts/Moderation/Domain/Report/DTOs';
import { ReportReadModel } from '@Contexts/Moderation/Domain/Report/ReportReadModels';

/** One row a report. A report never changes yet, so a stored one is only ever read. */
export const REPORTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS reports (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    message_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    reporter_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    reported_at TEXT NOT NULL,
    status TEXT NOT NULL,
    version INTEGER NOT NULL
  );
`;

type ReportRow = {
  id: string;
  message_id: string;
  conversation_id: string;
  sender_id: string;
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
        'INSERT INTO reports (id, message_id, conversation_id, sender_id, reporter_id, reason, reported_at, status, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1) ON CONFLICT (id) DO NOTHING',
        s.id,
        s.messageId,
        s.conversationId,
        s.senderId,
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
    return {
      id: row.id,
      messageId: row.message_id,
      reporterId: row.reporter_id,
      reason: row.reason,
      reportedAt: row.reported_at,
      status: row.status,
    };
  }
}

function toSnapshot(row: ReportRow): ReportSnapshot {
  return {
    id: row.id,
    messageId: row.message_id,
    conversationId: row.conversation_id,
    senderId: row.sender_id,
    reporterId: row.reporter_id,
    reason: row.reason,
    reportedAt: row.reported_at,
    status: row.status,
    version: row.version,
  };
}
