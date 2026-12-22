import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IJourneyQueries } from '@Contexts/Journeys/Domain/Journey/Ports/IJourneyQueries';
import { JourneyView } from '@Contexts/Journeys/Domain/Journey/ReadModels';

import { JourneyRow } from './PostgresJourneys';
import { JOURNEYS_SCHEMA } from './JourneysSchema';

/** A row as its owner reads it. */
export function journeyViewOf(row: JourneyRow): JourneyView {
  return {
    id: row.id,
    kind: row.kind,
    revision: row.revision,
    status: row.status,
    constraints: row.constraints,
    startedAt: row.started_at,
    changedAt: row.changed_at,
  };
}

/** The journeys, as their owners read them. */
export class PostgresJourneyQueries implements IJourneyQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('journeys', JOURNEYS_SCHEMA);
  }

  async findOwned(id: string, ownerId: string): Promise<JourneyView | null> {
    const row = await this.database.get<JourneyRow>(
      'SELECT * FROM journeys WHERE id = ? AND owner_id = ?',
      id,
      ownerId,
    );
    return row ? journeyViewOf(row) : null;
  }

  async listByOwner(ownerId: string): Promise<JourneyView[]> {
    const rows = await this.database.all<JourneyRow>(
      'SELECT * FROM journeys WHERE owner_id = ? ORDER BY changed_at DESC, seq DESC',
      ownerId,
    );
    return rows.map(journeyViewOf);
  }
}
