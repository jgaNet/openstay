import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ModerationCaseSnapshot } from '@Contexts/Moderation/Domain/ModerationCase/DTOs';
import { ListingReportReason } from '@Contexts/Moderation/Domain/ModerationCase/ListingReportRules';
import { IModerationCaseRepository } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IModerationCaseRepository';
import { ModerationCase } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCase';

/**
 * The cases of listings and their reports. A case is one row per listing (unique), and a report one row per report; while a report is
 * open, one account has one of a listing, enforced by the partial unique index, so a concurrent second report cannot be kept.
 */
export const MODERATION_CASES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS moderation_cases (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    listing_id TEXT NOT NULL UNIQUE,
    version INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS moderation_listing_reports (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    case_id TEXT NOT NULL,
    listing_id TEXT NOT NULL,
    reporter_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    details TEXT,
    reported_at TEXT NOT NULL,
    status TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS moderation_listing_reports_one_open
    ON moderation_listing_reports (listing_id, reporter_id) WHERE status = 'OPEN';
`;

type CaseRow = { id: string; listing_id: string; version: number };
type ReportRow = {
  id: string;
  reporter_id: string;
  reason: ListingReportReason;
  details: string | null;
  reported_at: string;
  status: 'OPEN';
};

/** The cases in the database, read as the aggregates they make, and saved at the version they were read at. */
export class PostgresModerationCases implements IModerationCaseRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('moderation', MODERATION_CASES_SCHEMA);
  }

  async findByListing(listingId: string): Promise<ModerationCase | null> {
    const row = await this.database.get<CaseRow>('SELECT * FROM moderation_cases WHERE listing_id = ?', listingId);
    if (!row) return null;
    const reports = await this.database.all<ReportRow>(
      'SELECT id, reporter_id, reason, details, reported_at, status FROM moderation_listing_reports WHERE case_id = ? ORDER BY seq',
      row.id,
    );
    return ModerationCase.fromSnapshot({
      id: row.id,
      version: row.version,
      listingId: row.listing_id,
      reports: reports.map(each => ({
        id: each.id,
        reporterId: each.reporter_id,
        reason: each.reason,
        details: each.details,
        reportedAt: each.reported_at,
        status: each.status,
      })),
    });
  }

  async save(moderationCase: ModerationCase): Promise<IResult<undefined>> {
    const s: ModerationCaseSnapshot = moderationCase.toSnapshot();
    try {
      const changes =
        s.version === 0
          ? await this.database.run(
              'INSERT INTO moderation_cases (id, listing_id, version) VALUES (?, ?, 1) ON CONFLICT (listing_id) DO NOTHING',
              s.id,
              s.listingId,
            )
          : await this.database.run(
              'UPDATE moderation_cases SET version = ? WHERE id = ? AND version = ?',
              s.version + 1,
              s.id,
              s.version,
            );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Moderation', 'The reports of the listing changed since they were read', {
            listingId: s.listingId,
          }),
        );
      }
      // A report is kept with its case; its id is unique, so a report kept already is left as it is.
      for (const each of s.reports) {
        await this.database.run(
          `INSERT INTO moderation_listing_reports (id, case_id, listing_id, reporter_id, reason, details, reported_at, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
          each.id,
          s.id,
          s.listingId,
          each.reporterId,
          each.reason,
          each.details,
          each.reportedAt,
          each.status,
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}
