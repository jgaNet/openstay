import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { AppealStatus, ReportKind, ReportStatus } from '@Contexts/Moderation/Domain/ModerationCase/DTOs';
import {
  AppealQueueItem,
  AppealReadModel,
  ReportQueueItem,
  ReportReadModel,
} from '@Contexts/Moderation/Domain/ModerationCase/ReadModels';
import { IReportQueries } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IReportQueries';

import { MODERATION_MIGRATIONS, MODERATION_SCHEMA } from './ModerationSchema';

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
  appeal_reason: string | null;
  appeal_made_at: string | null;
  appeal_status: AppealStatus | null;
  appeal_note: string | null;
  appeal_answered_by: string | null;
  appeal_answered_at: string | null;
};

type AppealRow = Row & { owner_id: string };

const APPEAL_STATUS: Record<AppealStatus, AppealReadModel['status']> = {
  OPEN: 'open',
  CONFIRMED: 'confirmed',
  REVERSED: 'reversed',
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
    for (const [id, sql] of MODERATION_MIGRATIONS) database.migration(id, 'moderation', sql);
  }

  async read(id: string): Promise<ReportReadModel | null> {
    const row = await this.database.get<Row>('SELECT * FROM moderation_case_reports WHERE id = ?', id);
    return row ? readModel(row) : null;
  }

  async listAbout(kind: ReportKind, subjectId: string): Promise<ReportReadModel[]> {
    const rows = await this.database.all<Row>(
      'SELECT * FROM moderation_case_reports WHERE subject_kind = ? AND subject_id = ? ORDER BY reported_at, seq',
      kind,
      subjectId,
    );
    return rows.map(readModel);
  }

  async listOpenAppeals(): Promise<AppealQueueItem[]> {
    const rows = await this.database.all<AppealRow>(
      `SELECT r.*, c.owner_id FROM moderation_case_reports AS r
       JOIN moderation_subject_cases AS c ON c.id = r.case_id
       WHERE r.appeal_status = 'OPEN' ORDER BY r.appeal_made_at, r.seq`,
    );
    return rows.map(row => ({
      reportId: row.id,
      kind: row.subject_kind,
      subjectId: row.subject_id,
      ownerId: row.owner_id,
      reason: row.appeal_reason!,
      madeAt: row.appeal_made_at!,
      decisionNote: row.note!,
      decidedBy: row.closed_by!,
      decidedAt: row.closed_at!,
    }));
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

function readModel(row: Row): ReportReadModel {
  return {
    ...queueItem(row),
    status: STATUS[row.status],
    note: row.note,
    closedBy: row.closed_by,
    closedAt: row.closed_at,
    appeal:
      row.appeal_status === null
        ? null
        : {
            status: APPEAL_STATUS[row.appeal_status],
            reason: row.appeal_reason!,
            madeAt: row.appeal_made_at!,
            note: row.appeal_note,
            answeredBy: row.appeal_answered_by,
            answeredAt: row.appeal_answered_at,
          },
  };
}
