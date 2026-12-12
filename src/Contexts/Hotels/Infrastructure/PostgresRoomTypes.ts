import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { RoomTypeSnapshot } from '@Contexts/Hotels/Domain/RoomType/DTOs';
import { IRoomTypeRepository } from '@Contexts/Hotels/Domain/RoomType/Ports/IRoomTypeRepository';
import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';

import { HOTELS_SCHEMA } from './HotelsSchema';

/** One room type row, as the database keeps it; its units are rows of their own. */
export type RoomTypeRow = {
  id: string;
  establishment_id: string;
  organisation_id: string;
  host_id: string;
  name: string;
  description: string;
  capacity: number;
  language: string | null;
  translations_json: string | null;
  channel_closed_json?: string | null;
  nightly_price: number;
  city: string;
  country: string;
  currency: string;
  added_at: string;
  version: number;
};

/** A row and its units as the room type it was saved as, with its version. */
export function roomTypeSnapshotOf(row: RoomTypeRow, unitIds: string[]): RoomTypeSnapshot {
  return {
    id: row.id,
    version: row.version,
    establishmentId: row.establishment_id,
    organisationId: row.organisation_id,
    hostId: row.host_id,
    name: row.name,
    description: row.description,
    capacity: row.capacity,
    language: row.language ?? null,
    translations: JSON.parse(row.translations_json ?? '[]'),
    nightlyPrice: row.nightly_price,
    city: row.city,
    country: row.country,
    currency: row.currency,
    unitIds,
    addedAt: row.added_at,
    channelClosed: JSON.parse(row.channel_closed_json ?? '{}'),
  };
}

/** The unit ids of each room type given, by type, in their order: one query for all of them. */
export async function unitsOf(database: PostgresDatabase, roomTypeIds: string[]): Promise<Map<string, string[]>> {
  const byType = new Map<string, string[]>();
  if (roomTypeIds.length === 0) return byType;
  const rows = await database.all<{ room_type_id: string; listing_id: string }>(
    `SELECT room_type_id, listing_id FROM room_type_units
      WHERE room_type_id IN (SELECT value FROM json_array_elements_text(?::json)) ORDER BY position`,
    JSON.stringify(roomTypeIds),
  );
  for (const row of rows) byType.set(row.room_type_id, [...(byType.get(row.room_type_id) ?? []), row.listing_id]);
  return byType;
}

/**
 * The room types in the database, saved at the version they were read at (CONC-OPTIMISTIC). A type's units are replaced as a whole when
 * it is saved, in its order; the primary key on the listing refuses a listing made a unit of two types, as a programming error.
 */
export class PostgresRoomTypes implements IRoomTypeRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('hotels', HOTELS_SCHEMA);
  }

  async findById(id: string): Promise<RoomType | null> {
    const row = await this.database.get<RoomTypeRow>('SELECT * FROM room_types WHERE id = ?', id);
    if (!row) return null;
    const units = await unitsOf(this.database, [row.id]);
    return RoomType.fromSnapshot(roomTypeSnapshotOf(row, units.get(row.id) ?? []));
  }

  async findByUnit(listingId: string): Promise<RoomType | null> {
    const unit = await this.database.get<{ room_type_id: string }>(
      'SELECT room_type_id FROM room_type_units WHERE listing_id = ?',
      listingId,
    );
    return unit ? this.findById(unit.room_type_id) : null;
  }

  async unitIdsOfEstablishment(establishmentId: string): Promise<string[]> {
    const rows = await this.database.all<{ listing_id: string }>(
      `SELECT u.listing_id FROM room_type_units u JOIN room_types t ON t.id = u.room_type_id
        WHERE t.establishment_id = ? ORDER BY t.seq, u.position`,
      establishmentId,
    );
    return rows.map(row => row.listing_id);
  }

  async findByEstablishment(establishmentId: string): Promise<RoomType[]> {
    const rows = await this.database.all<RoomTypeRow>(
      'SELECT * FROM room_types WHERE establishment_id = ? ORDER BY seq',
      establishmentId,
    );
    const units = await unitsOf(
      this.database,
      rows.map(row => row.id),
    );
    return rows.map(row => RoomType.fromSnapshot(roomTypeSnapshotOf(row, units.get(row.id) ?? [])));
  }

  async save(roomType: RoomType): Promise<IResult<undefined>> {
    const s = roomType.toSnapshot();
    const changes =
      s.version === 0
        ? await this.database.run(
            `INSERT INTO room_types (id, establishment_id, organisation_id, host_id, name, description, capacity, nightly_price,
               city, country, currency, added_at, language, translations_json, channel_closed_json, version)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
            s.id,
            s.establishmentId,
            s.organisationId,
            s.hostId,
            s.name,
            s.description,
            s.capacity,
            s.nightlyPrice,
            s.city,
            s.country,
            s.currency,
            s.addedAt,
            s.language,
            JSON.stringify(s.translations),
            JSON.stringify(s.channelClosed ?? {}),
          )
        : await this.database.run(
            `UPDATE room_types SET name = ?, description = ?, capacity = ?, nightly_price = ?, language = ?, translations_json = ?,
               channel_closed_json = ?, version = ?
              WHERE id = ? AND version = ?`,
            s.name,
            s.description,
            s.capacity,
            s.nightlyPrice,
            s.language,
            JSON.stringify(s.translations),
            JSON.stringify(s.channelClosed ?? {}),
            s.version + 1,
            s.id,
            s.version,
          );
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Hotels', 'The room type changed since it was read', { id: s.id }),
      );
    }
    await this.database.run('DELETE FROM room_type_units WHERE room_type_id = ?', s.id);
    for (const [position, listingId] of s.unitIds.entries()) {
      await this.database.run(
        'INSERT INTO room_type_units (listing_id, room_type_id, position) VALUES (?, ?, ?)',
        listingId,
        s.id,
        position,
      );
    }
    return Result.ok(undefined);
  }
}
