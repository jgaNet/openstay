import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { GuideProgressSnapshot } from '@Contexts/Trips/Domain/GuideProgress/DTOs';
import { GuideProgress } from '@Contexts/Trips/Domain/GuideProgress/GuideProgress';
import { IGuideProgressQueries } from '@Contexts/Trips/Domain/GuideProgress/Ports/IGuideProgressQueries';
import { IGuideProgressRepository } from '@Contexts/Trips/Domain/GuideProgress/Ports/IGuideProgressRepository';

import { GUIDE_PROGRESS_SCHEMA } from './TripsSchema';

type ProgressRow = {
  id: string;
  trip_id: string | null;
  visit_id: string;
  account_id: string;
  current_step_id: string | null;
  completed_step_ids: string[];
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
  version: number;
};

const snapshotOf = (row: ProgressRow): GuideProgressSnapshot => ({
  id: row.id,
  version: row.version,
  tripId: row.trip_id ?? null,
  visitId: row.visit_id,
  accountId: row.account_id,
  currentStepId: row.current_step_id,
  completedStepIds: row.completed_step_ids,
  startedAt: row.started_at,
  completedAt: row.completed_at,
  updatedAt: row.updated_at,
});

/** Travellers' progress in visits' guides in the database (ADR 239), saved at the version it was read at. */
export class PostgresGuideProgress implements IGuideProgressRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('trips', GUIDE_PROGRESS_SCHEMA);
  }

  async find(visitId: string, accountId: string): Promise<GuideProgress | null> {
    const row = await this.database.get<ProgressRow>(
      'SELECT * FROM guide_progress WHERE visit_id = ? AND account_id = ?',
      visitId,
      accountId,
    );
    return row ? GuideProgress.fromSnapshot(snapshotOf(row)) : null;
  }

  async moveVisit(visitId: string, tripId: string | null): Promise<void> {
    await this.database.run('UPDATE guide_progress SET trip_id = ? WHERE visit_id = ?', tripId, visitId);
  }

  async save(progress: GuideProgress): Promise<IResult<undefined>> {
    const s = progress.toSnapshot();
    const done = JSON.stringify(s.completedStepIds);
    const changes =
      s.version === 0
        ? await this.database.run(
            `INSERT INTO guide_progress (id, trip_id, visit_id, account_id, current_step_id, completed_step_ids, started_at,
               completed_at, updated_at, version)
             VALUES (?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, 1) ON CONFLICT DO NOTHING`,
            s.id,
            s.tripId,
            s.visitId,
            s.accountId,
            s.currentStepId,
            done,
            s.startedAt,
            s.completedAt,
            s.updatedAt,
          )
        : await this.database.run(
            `UPDATE guide_progress SET current_step_id = ?, completed_step_ids = ?::jsonb, started_at = ?, completed_at = ?,
               updated_at = ?, version = ? WHERE id = ? AND version = ?`,
            s.currentStepId,
            done,
            s.startedAt,
            s.completedAt,
            s.updatedAt,
            s.version + 1,
            s.id,
            s.version,
          );
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Trips', 'The progress changed since it was read', { progressId: s.id }),
      );
    }
    return Result.ok(undefined);
  }

  async forgetVisit(visitId: string): Promise<void> {
    await this.database.run('DELETE FROM guide_progress WHERE visit_id = ?', visitId);
  }
}

/** A traveller's own progress, as they read it (ADR 239). */
export class PostgresGuideProgressQueries implements IGuideProgressQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('trips', GUIDE_PROGRESS_SCHEMA);
  }

  async find(visitId: string, accountId: string): Promise<GuideProgressSnapshot | null> {
    const row = await this.database.get<ProgressRow>(
      'SELECT * FROM guide_progress WHERE visit_id = ? AND account_id = ?',
      visitId,
      accountId,
    );
    return row ? snapshotOf(row) : null;
  }

  async ofTrip(tripId: string, accountId: string): Promise<Map<string, GuideProgressSnapshot>> {
    const rows = await this.database.all<ProgressRow>(
      'SELECT * FROM guide_progress WHERE trip_id = ? AND account_id = ?',
      tripId,
      accountId,
    );
    return new Map(rows.map(row => [row.visit_id, snapshotOf(row)]));
  }
  async ofAgenda(accountId: string): Promise<Map<string, GuideProgressSnapshot>> {
    const rows = await this.database.all<ProgressRow>(
      'SELECT * FROM guide_progress WHERE trip_id IS NULL AND account_id = ?',
      accountId,
    );
    return new Map(rows.map(row => [row.visit_id, snapshotOf(row)]));
  }
}
