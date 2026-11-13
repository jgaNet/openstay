import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ReportKind, ReportStatus } from '@Contexts/Moderation/Domain/ModerationCase/DTOs';
import { ReportQueueItem, ReportReadModel } from '@Contexts/Moderation/Domain/ModerationCase/ReadModels';
import { IReportQueries } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IReportQueries';

import { MODERATION_SCHEMA } from './ModerationSchema';

type Row = {
  id: string;
  subject_kind: ReportKind;
  subject_id: string;
  reporter_id: string;
  reason: string;
  details: string | null;
  reported_at: string;
  status: ReportStatus;
  note: string | null;
  closed_by: string | null;
  closed_at: string | null;
};

const STATUS: Record<ReportStatus, ReportReadModel['status']> = {
  OPEN: 'open',
  DISMISSED: 'dismissed',
  UPHELD: 'upheld',
};

/** What the administrators read of the reports, over the case tables. */
export class PostgresReportQueries implements IReportQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('moderation', MODERATION_SCHEMA);
  }

  async read(id: string): Promise<ReportReadModel | null> {
    const row = await this.database.get<Row>('SELECT * FROM moderation_case_reports WHERE id = ?', id);
    if (!row) return null;
    return {
      ...queueItem(row),
      status: STATUS[row.status],
      note: row.note,
      closedBy: row.closed_by,
      closedAt: row.closed_at,
    };
  }

  async countOpen(): Promise<number> {
    const row = await this.database.get<{ n: string | number }>(
      "SELECT COUNT(*) AS n FROM moderation_case_reports WHERE status = 'OPEN'",
    );
    return row ? Number(row.n) : 0;
  }

  async listOpen(): Promise<ReportQueueItem[]> {
    const rows = await this.database.all<Row>(
      'SELECT * FROM moderation_case_reports WHERE status = ? ORDER BY reported_at, seq',
      'OPEN',
    );
    return rows.map(queueItem);
  }
}

function queueItem(row: Row): ReportQueueItem {
  return {
    id: row.id,
    kind: row.subject_kind,
    subjectId: row.subject_id,
    reporterId: row.reporter_id,
    reason: row.reason,
    details: row.details,
    createdAt: row.reported_at,
  };
}
