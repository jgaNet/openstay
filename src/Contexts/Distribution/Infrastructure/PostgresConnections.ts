import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Connection } from '@Contexts/Distribution/Domain/Connection/Connection';
import { ConnectionSnapshot, ConnectionStatus, Reservation } from '@Contexts/Distribution/Domain/Connection/DTOs';
import { IConnectionRepository } from '@Contexts/Distribution/Domain/Connection/Ports/IConnectionRepository';
import { PropertyAlreadyConnected } from '@Contexts/Distribution/Domain/Connection/ConnectionExceptions';

import { DISTRIBUTION_SCHEMA } from './DistributionSchema';

/** The index that holds one live connection per property (DistributionSchema). */
const ONE_LIVE_PER_PROPERTY = 'channel_connections_one_live_per_property';

/** Whether a failed statement broke the one live connection per property: another establishment took the property first. */
function tookProperty(error: unknown): boolean {
  const { code, constraint } = error as { code?: string; constraint?: string };
  return code === '23505' && constraint === ONE_LIVE_PER_PROPERTY;
}

/** One connection row, as the database keeps it. */
export type ConnectionRow = {
  id: string;
  establishment_id: string;
  organisation_id: string;
  channel: string;
  property_id: string;
  status: ConnectionStatus;
  connected_at: string;
  mappings_json: string;
  applied_json: string;
  request_ids_json: string;
  activity_json: string;
  version: number;
};

/** One booking row of a connection, as the database keeps it. */
export type ReservationRow = {
  booking_id: string;
  connection_id: string;
  room_type_id: string;
  check_in: string;
  check_out: string;
  total: number;
  currency: string;
  status: Reservation['status'];
  reason: string | null;
};

export function reservationOf(row: ReservationRow): Reservation {
  return {
    bookingId: row.booking_id,
    roomTypeId: row.room_type_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    total: row.total,
    currency: row.currency,
    status: row.status,
    reason: row.reason,
  };
}

/** The connections in the database, saved at the version they were read at (CONC-OPTIMISTIC), their bookings written with them. */
export class PostgresConnections implements IConnectionRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('distribution', DISTRIBUTION_SCHEMA);
  }

  async findById(id: string): Promise<Connection | null> {
    return this.load(await this.database.get<ConnectionRow>('SELECT * FROM channel_connections WHERE id = ?', id));
  }

  async findByEstablishment(establishmentId: string): Promise<Connection | null> {
    return this.load(
      await this.database.get<ConnectionRow>(
        'SELECT * FROM channel_connections WHERE establishment_id = ?',
        establishmentId,
      ),
    );
  }

  async findByProperty(channel: string, propertyId: string): Promise<Connection | null> {
    return this.load(
      await this.database.get<ConnectionRow>(
        `SELECT * FROM channel_connections WHERE channel = ? AND property_id = ?
         ORDER BY (status = 'disconnected'), connected_at DESC LIMIT 1`,
        channel,
        propertyId,
      ),
    );
  }

  async findByReservation(bookingId: string): Promise<Connection | null> {
    const row = await this.database.get<{ connection_id: string }>(
      'SELECT connection_id FROM channel_reservations WHERE booking_id = ?',
      bookingId,
    );
    return row ? this.findById(row.connection_id) : null;
  }

  async save(connection: Connection): Promise<IResult<undefined>> {
    const s = connection.toSnapshot();
    const json = [
      JSON.stringify(s.mappings),
      JSON.stringify(s.applied),
      JSON.stringify(s.requestIds),
      JSON.stringify(s.activity),
    ] as const;
    let changes: number;
    if (s.version === 0) {
      try {
        changes = await this.database.run(
          `INSERT INTO channel_connections (id, establishment_id, organisation_id, channel, property_id, status, connected_at,
             mappings_json, applied_json, request_ids_json, activity_json, version)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          s.id,
          s.establishmentId,
          s.organisationId,
          s.channel,
          s.propertyId,
          s.status,
          s.connectedAt,
          ...json,
        );
      } catch (error) {
        // Another establishment connected the property first: the refusal is named. Two first connections of one establishment race
        // on its one row: the second is a conflict, re-decided on the first's.
        if (tookProperty(error)) return Result.fail(new PropertyAlreadyConnected(s.propertyId));
        if ((error as { code?: string }).code === '23505') changes = 0;
        else throw error;
      }
    } else {
      try {
        changes = await this.database.run(
          `UPDATE channel_connections SET property_id = ?, status = ?, connected_at = ?, mappings_json = ?, applied_json = ?,
             request_ids_json = ?, activity_json = ?, version = ?
           WHERE id = ? AND version = ?`,
          s.propertyId,
          s.status,
          s.connectedAt,
          ...json,
          s.version + 1,
          s.id,
          s.version,
        );
      } catch (error) {
        // A connection reconnected, or resumed, to a property another establishment connected meanwhile.
        if (tookProperty(error)) return Result.fail(new PropertyAlreadyConnected(s.propertyId));
        throw error;
      }
    }
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Distribution', 'The connection changed since it was read', { id: s.id }),
      );
    }

    for (const each of s.reservations) {
      await this.database.run(
        `INSERT INTO channel_reservations (booking_id, connection_id, room_type_id, check_in, check_out, total, currency, status, reason)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (booking_id) DO UPDATE
         SET check_in = EXCLUDED.check_in, check_out = EXCLUDED.check_out, total = EXCLUDED.total, status = EXCLUDED.status,
             reason = EXCLUDED.reason`,
        each.bookingId,
        s.id,
        each.roomTypeId,
        each.checkIn,
        each.checkOut,
        each.total,
        each.currency,
        each.status,
        each.reason,
      );
    }
    return Result.ok(undefined);
  }

  private async load(row: ConnectionRow | undefined): Promise<Connection | null> {
    if (!row) return null;
    const reservations = await this.database.all<ReservationRow>(
      'SELECT * FROM channel_reservations WHERE connection_id = ? ORDER BY seq',
      row.id,
    );
    return Connection.fromSnapshot(snapshotOf(row, reservations.map(reservationOf)));
  }
}

/** A row and its bookings as the connection they were saved as, with its version. */
export function snapshotOf(row: ConnectionRow, reservations: Reservation[]): ConnectionSnapshot {
  return {
    id: row.id,
    version: row.version,
    establishmentId: row.establishment_id,
    organisationId: row.organisation_id,
    channel: row.channel,
    propertyId: row.property_id,
    status: row.status,
    connectedAt: row.connected_at,
    mappings: JSON.parse(row.mappings_json),
    applied: JSON.parse(row.applied_json),
    requestIds: JSON.parse(row.request_ids_json),
    reservations,
    activity: JSON.parse(row.activity_json),
  };
}
