import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  CaseSubject,
  ModerationCaseSnapshot,
  ReportEntrySnapshot,
  ReportKind,
  ReportStatus,
} from '@Contexts/Moderation/Domain/ModerationCase/DTOs';
import { ModerationCase } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCase';
import { IModerationCaseRepository } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IModerationCaseRepository';

import { MODERATION_SCHEMA } from './ModerationSchema';

type CaseRow = { id: string; subject_kind: ReportKind; subject_id: string; version: number };
type ReportRow = {
  id: string;
  reporter_id: string;
  reason: string;
  details: string | null;
  reported_at: string;
  status: ReportStatus;
  note: string | null;
  closed_by: string | null;
  closed_at: string | null;
};

/**
 * The cases in the database, read as the aggregates they make and saved at the version they were read at (ADR 66). A case is one row
 * per subject, unique; a report one row per report, upserted with its case so a closing is kept with the case that decided it.
 */
export class PostgresModerationCases implements IModerationCaseRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('moderation', MODERATION_SCHEMA);
  }

  async findBySubject(subject: CaseSubject): Promise<ModerationCase | null> {
    const row = await this.database.get<CaseRow>(
      'SELECT * FROM moderation_subject_cases WHERE subject_kind = ? AND subject_id = ?',
      subject.kind,
      subject.subjectId,
    );
    return row ? this.load(row) : null;
  }

  async findByReport(reportId: string): Promise<ModerationCase | null> {
    const row = await this.database.get<CaseRow>(
      `SELECT c.* FROM moderation_case_reports AS r
       JOIN moderation_subject_cases AS c ON c.id = r.case_id
       WHERE r.id = ?`,
      reportId,
    );
    return row ? this.load(row) : null;
  }

  async save(moderationCase: ModerationCase): Promise<IResult<undefined>> {
    const s: ModerationCaseSnapshot = moderationCase.toSnapshot();
    try {
      const changes =
        s.version === 0
          ? await this.database.run(
              'INSERT INTO moderation_subject_cases (id, subject_kind, subject_id, version) VALUES (?, ?, ?, 1) ON CONFLICT (subject_kind, subject_id) DO NOTHING',
              s.id,
              s.kind,
              s.subjectId,
            )
          : await this.database.run(
              'UPDATE moderation_subject_cases SET version = ? WHERE id = ? AND version = ?',
              s.version + 1,
              s.id,
              s.version,
            );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Moderation', 'The reports of the subject changed since they were read', {
            kind: s.kind,
            subjectId: s.subjectId,
          }),
        );
      }
      for (const each of s.reports) {
        await this.database.run(
          `INSERT INTO moderation_case_reports
             (id, case_id, subject_kind, subject_id, reporter_id, reason, details, reported_at, status, note, closed_by, closed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET
             status = EXCLUDED.status, note = EXCLUDED.note, closed_by = EXCLUDED.closed_by, closed_at = EXCLUDED.closed_at`,
          each.id,
          s.id,
          s.kind,
          s.subjectId,
          each.reporterId,
          each.reason,
          each.details,
          each.reportedAt,
          each.status,
          each.note,
          each.closedBy,
          each.closedAt,
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }

  private async load(row: CaseRow): Promise<ModerationCase> {
    const reports = await this.database.all<ReportRow>(
      `SELECT id, reporter_id, reason, details, reported_at, status, note, closed_by, closed_at
       FROM moderation_case_reports WHERE case_id = ? ORDER BY seq`,
      row.id,
    );
    return ModerationCase.fromSnapshot({
      id: row.id,
      version: row.version,
      kind: row.subject_kind,
      subjectId: row.subject_id,
      reports: reports.map((each): ReportEntrySnapshot => ({
        id: each.id,
        reporterId: each.reporter_id,
        reason: each.reason,
        details: each.details,
        reportedAt: each.reported_at,
        status: each.status,
        note: each.note,
        closedBy: each.closed_by,
        closedAt: each.closed_at,
      })),
    });
  }
}
