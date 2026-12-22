import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { hotelCodeExpiry } from '@Contexts/Distribution/Domain/Connection/Connection';
import { ActivityEntry } from '@Contexts/Distribution/Domain/Connection/DTOs';
import { IConnectionQueries } from '@Contexts/Distribution/Domain/Connection/Ports/IConnectionQueries';
import { ConnectionView, NotToldView } from '@Contexts/Distribution/Domain/Connection/ReadModels';

import { DISTRIBUTION_MIGRATIONS, DISTRIBUTION_SCHEMA } from './DistributionSchema';
import { ConnectionRow } from './PostgresConnections';

/** The connections as their readers read them, from the rows the repository writes. */
export class PostgresConnectionQueries implements IConnectionQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('distribution', DISTRIBUTION_SCHEMA);
    for (const [id, sql] of DISTRIBUTION_MIGRATIONS) database.migration(id, 'distribution', sql);
  }

  async findByEstablishment(establishmentId: string): Promise<ConnectionView | null> {
    const row = await this.database.get<ConnectionRow>(
      'SELECT * FROM channel_connections WHERE establishment_id = ?',
      establishmentId,
    );
    return row ? viewOf(row) : null;
  }

  async findById(connectionId: string): Promise<ConnectionView | null> {
    const row = await this.database.get<ConnectionRow>('SELECT * FROM channel_connections WHERE id = ?', connectionId);
    return row ? viewOf(row) : null;
  }

  async activityOf(connectionId: string): Promise<ActivityEntry[]> {
    const row = await this.database.get<{ activity_json: string }>(
      'SELECT activity_json FROM channel_connections WHERE id = ?',
      connectionId,
    );
    return row ? (JSON.parse(row.activity_json) as ActivityEntry[]) : [];
  }

  async notToldOf(connectionId: string): Promise<NotToldView[]> {
    const activity = await this.activityOf(connectionId);
    const rows = await this.database.all<{ booking_id: string; reason: string | null }>(
      `SELECT booking_id, reason FROM channel_reservations WHERE connection_id = ? AND status = 'notTold' ORDER BY seq DESC`,
      connectionId,
    );
    return rows.map(row => ({
      bookingId: row.booking_id,
      subject: 'reservation' as const,
      reason: row.reason ?? 'notTold',
      at: activity.find(entry => entry.bookingId === row.booking_id)?.at ?? '',
    }));
  }
}

function viewOf(row: ConnectionRow): ConnectionView {
  return {
    id: row.id,
    establishmentId: row.establishment_id,
    organisationId: row.organisation_id,
    channel: row.channel,
    propertyId: row.property_id,
    status: row.status,
    connectedAt: row.connected_at,
    mappings: JSON.parse(row.mappings_json),
    hotelCode: row.hotel_code ?? row.property_id,
    hotelCodeExpiresAt: row.status === 'pending' ? hotelCodeExpiry(row.connected_at).toISOString() : null,
    // Whether it is past is the reader's to say, with Akoste's one now (GetChannelConnection).
    hotelCodeExpired: false,
  };
}
