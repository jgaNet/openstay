import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { AgendaSnapshot } from '@Contexts/Trips/Domain/Agenda/DTOs';
import { IAgendaQueries } from '@Contexts/Trips/Domain/Agenda/Ports/IAgendaQueries';
import { TripSnapshot } from '@Contexts/Trips/Domain/Trip/DTOs';

import { AGENDAS_SCHEMA } from './TripsSchema';
import { AgendaRow, agendaSnapshotOf } from './PostgresAgendas';
import { TripRow, tripSnapshotOf } from './PostgresTrips';

/** An agenda and the trips beside it, as their readers read them (ADR 192). */
export class PostgresAgendaQueries implements IAgendaQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('trips', AGENDAS_SCHEMA);
  }

  async findByOwner(accountId: string): Promise<AgendaSnapshot | null> {
    const row = await this.database.get<AgendaRow>('SELECT * FROM agendas WHERE owner_id = ?', accountId);
    return row ? agendaSnapshotOf(row) : null;
  }

  async findByCalendarSecret(secret: string): Promise<AgendaSnapshot | null> {
    const row = await this.database.get<AgendaRow>('SELECT * FROM agendas WHERE calendar_secret = ?', secret);
    return row ? agendaSnapshotOf(row) : null;
  }

  async tripsOfMember(accountId: string): Promise<TripSnapshot[]> {
    const rows = await this.database.all<TripRow>(
      'SELECT * FROM trips WHERE NOT deleted AND members @> ?::jsonb ORDER BY from_day, created_at, seq',
      JSON.stringify([{ accountId }]),
    );
    return rows.map(tripSnapshotOf);
  }
}
