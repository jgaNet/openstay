import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { TripSnapshot } from '@Contexts/Trips/Domain/Trip/DTOs';
import { ITripQueries } from '@Contexts/Trips/Domain/Trip/Ports/ITripQueries';
import { TripCalendarSource, TripSummaryView } from '@Contexts/Trips/Domain/Trip/ReadModels';

import { stagesOf, TripRow, tripSnapshotOf, visitsOf } from './PostgresTrips';
import { TRIPS_SCHEMA } from './TripsSchema';

/** The trips, as their readers read them. */
export class PostgresTripQueries implements ITripQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('trips', TRIPS_SCHEMA);
  }

  async findRecord(id: string): Promise<TripSnapshot | null> {
    const row = await this.database.get<TripRow>('SELECT * FROM trips WHERE id = ? AND NOT deleted', id);
    return row ? tripSnapshotOf(row) : null;
  }

  async findByInvitation(invitation: string): Promise<TripSnapshot | null> {
    const row = await this.database.get<TripRow>(
      'SELECT * FROM trips WHERE invitation = ? AND NOT deleted',
      invitation,
    );
    return row ? tripSnapshotOf(row) : null;
  }

  async findByShareKey(key: string): Promise<TripSnapshot | null> {
    const row = await this.database.get<TripRow>('SELECT * FROM trips WHERE share_key = ? AND NOT deleted', key);
    return row ? tripSnapshotOf(row) : null;
  }

  async findCalendar(secret: string): Promise<TripCalendarSource | null> {
    const row = await this.database.get<TripRow>(
      'SELECT * FROM trips WHERE NOT deleted AND members @> ?::jsonb',
      JSON.stringify([{ calendarSecret: secret }]),
    );
    if (!row) return null;
    const member = (row.members as { calendarSecret: string; reminders?: Record<string, number> }[]).find(
      m => m.calendarSecret === secret,
    );
    return {
      id: row.id,
      name: row.name,
      stages: stagesOf(row),
      visits: visitsOf(row),
      reminders: member?.reminders ?? {},
    };
  }

  async listByMember(accountId: string): Promise<TripSummaryView[]> {
    const rows = await this.database.all<TripRow>(
      'SELECT * FROM trips WHERE NOT deleted AND members @> ?::jsonb ORDER BY from_day, created_at, seq',
      JSON.stringify([{ accountId }]),
    );
    return rows.map(row => ({
      id: row.id,
      name: row.name,
      from: row.from_day,
      to: row.to_day,
      ownerId: row.owner_id,
      stages: row.stages.length,
      visits: row.visits.length,
      members: row.members.length,
    }));
  }
}
