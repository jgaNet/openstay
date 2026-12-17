import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ExperienceOccurrenceSnapshot, OccurrenceStatus } from '@Contexts/Experiences/Domain/ExperienceOccurrence/DTOs';
import { ExperienceOccurrence } from '@Contexts/Experiences/Domain/ExperienceOccurrence/ExperienceOccurrence';
import { IExperienceOccurrenceRepository } from '@Contexts/Experiences/Domain/ExperienceOccurrence/Ports/IExperienceOccurrenceRepository';

import { EXPERIENCES_SCHEMA } from './ExperiencesSchema';

/** One occurrence row, as the database keeps it. */
export type OccurrenceRow = {
  id: string;
  experience_id: string;
  account_id: string;
  organisation_id: string | null;
  time_zone: string;
  local_start: string;
  local_end: string;
  starts_at: string;
  ends_at: string;
  capacity: number | null;
  status: OccurrenceStatus;
  scheduled_at: string;
  cancelled_at: string | null;
  version: number;
};

/** A row as the occurrence it was saved as, with its version. */
export function occurrenceSnapshotOf(row: OccurrenceRow): ExperienceOccurrenceSnapshot {
  return {
    id: row.id,
    version: row.version,
    experienceId: row.experience_id,
    accountId: row.account_id,
    organisationId: row.organisation_id,
    timeZone: row.time_zone,
    start: row.local_start,
    end: row.local_end,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    capacity: row.capacity,
    status: row.status,
    scheduledAt: row.scheduled_at,
    cancelledAt: row.cancelled_at,
  };
}

/** The occurrences in the database, saved at the version they were read at (CONC-OPTIMISTIC). */
export class PostgresExperienceOccurrences implements IExperienceOccurrenceRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('experiences', EXPERIENCES_SCHEMA);
  }

  async findById(id: string): Promise<ExperienceOccurrence | null> {
    const row = await this.database.get<OccurrenceRow>('SELECT * FROM experience_occurrences WHERE id = ?', id);
    return row ? ExperienceOccurrence.fromSnapshot(occurrenceSnapshotOf(row)) : null;
  }

  async save(occurrence: ExperienceOccurrence): Promise<IResult<undefined>> {
    const s = occurrence.toSnapshot();
    const changes =
      s.version === 0
        ? await this.database.run(
            `INSERT INTO experience_occurrences (id, experience_id, account_id, organisation_id, time_zone, local_start, local_end,
               starts_at, ends_at, capacity, status, scheduled_at, cancelled_at, version)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
             ON CONFLICT (id) DO NOTHING`,
            s.id,
            s.experienceId,
            s.accountId,
            s.organisationId,
            s.timeZone,
            s.start,
            s.end,
            s.startsAt,
            s.endsAt,
            s.capacity,
            s.status,
            s.scheduledAt,
            s.cancelledAt,
          )
        : await this.database.run(
            `UPDATE experience_occurrences SET status = ?, cancelled_at = ?, version = ? WHERE id = ? AND version = ?`,
            s.status,
            s.cancelledAt,
            s.version + 1,
            s.id,
            s.version,
          );
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Experiences', 'The occurrence changed since it was read', { id: s.id }),
      );
    }
    return Result.ok(undefined);
  }
}
