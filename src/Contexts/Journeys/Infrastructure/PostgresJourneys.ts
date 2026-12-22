import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { JourneyConstraintsValue, JourneySnapshot } from '@Contexts/Journeys/Domain/Journey/DTOs';
import { Journey } from '@Contexts/Journeys/Domain/Journey/Journey';
import { IJourneyRepository } from '@Contexts/Journeys/Domain/Journey/Ports/IJourneyRepository';

import { JOURNEYS_SCHEMA } from './JourneysSchema';

/** One journey row, as the database keeps it. */
export type JourneyRow = {
  id: string;
  kind: JourneySnapshot['kind'];
  owner_id: string;
  revision: number;
  status: JourneySnapshot['status'];
  constraints: JourneyConstraintsValue;
  listing_id: string | null;
  quote_id: string | null;
  quote_revision: number | null;
  started_at: string;
  changed_at: string;
  version: number;
};

/** A row as the journey it was saved as, with its version. */
export function journeySnapshotOf(row: JourneyRow): JourneySnapshot {
  return {
    id: row.id,
    version: row.version,
    kind: row.kind,
    ownerId: row.owner_id,
    revision: row.revision,
    status: row.status,
    constraints: row.constraints,
    listingId: row.listing_id,
    quote:
      row.quote_id !== null && row.quote_revision !== null ? { id: row.quote_id, revision: row.quote_revision } : null,
    startedAt: row.started_at,
    changedAt: row.changed_at,
  };
}

/** The journeys in the database, read as the aggregates they make and saved at the version they were read at (CONC-OPTIMISTIC). */
export class PostgresJourneys implements IJourneyRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('journeys', JOURNEYS_SCHEMA);
  }

  async findById(id: string): Promise<Journey | null> {
    const row = await this.database.get<JourneyRow>('SELECT * FROM journeys WHERE id = ?', id);
    return row ? Journey.fromSnapshot(journeySnapshotOf(row)) : null;
  }

  async save(journey: Journey): Promise<IResult<undefined>> {
    const s = journey.toSnapshot();
    const constraints = JSON.stringify(s.constraints);
    const changes =
      s.version === 0
        ? await this.database.run(
            `INSERT INTO journeys (id, kind, owner_id, revision, status, constraints, listing_id, quote_id, quote_revision,
                                   started_at, changed_at, version)
             VALUES (?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?, 1)`,
            s.id,
            s.kind,
            s.ownerId,
            s.revision,
            s.status,
            constraints,
            s.listingId,
            s.quote?.id ?? null,
            s.quote?.revision ?? null,
            s.startedAt,
            s.changedAt,
          )
        : await this.database.run(
            `UPDATE journeys SET revision = ?, status = ?, constraints = ?::jsonb, listing_id = ?, quote_id = ?, quote_revision = ?,
                                 changed_at = ?, version = ?
             WHERE id = ? AND version = ?`,
            s.revision,
            s.status,
            constraints,
            s.listingId,
            s.quote?.id ?? null,
            s.quote?.revision ?? null,
            s.changedAt,
            s.version + 1,
            s.id,
            s.version,
          );
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Journeys', 'The journey changed since it was read', { journeyId: s.id }),
      );
    }
    return Result.ok(undefined);
  }
}
