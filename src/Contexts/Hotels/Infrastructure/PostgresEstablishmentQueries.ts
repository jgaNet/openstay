import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  IEstablishmentQueries,
  RoomTypePlace,
} from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentQueries';
import { EstablishmentView, RoomTypeView } from '@Contexts/Hotels/Domain/Establishment/ReadModels';

import { EstablishmentRow, establishmentSnapshotOf } from './PostgresEstablishments';
import { RoomTypeRow, unitsOf } from './PostgresRoomTypes';
import { HOTELS_SCHEMA } from './HotelsSchema';

type RoomTypeWithEstablishmentRow = RoomTypeRow & {
  establishment_name: string;
  establishment_status: string;
  latitude: number | null;
  longitude: number | null;
};

/** What the readers of establishments and room types read, over the tables the aggregates are saved to. */
export class PostgresEstablishmentQueries implements IEstablishmentQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('hotels', HOTELS_SCHEMA);
  }

  async findView(id: string): Promise<EstablishmentView | null> {
    const row = await this.database.get<EstablishmentRow>('SELECT * FROM establishments WHERE id = ?', id);
    if (!row) return null;
    const [view] = await this.views([row]);
    return view;
  }

  async findByOrganisations(organisationIds: string[]): Promise<EstablishmentView[]> {
    if (organisationIds.length === 0) return [];
    const rows = await this.database.all<EstablishmentRow>(
      `SELECT * FROM establishments WHERE organisation_id IN (SELECT value FROM json_array_elements_text(?::json))
        ORDER BY seq DESC`,
      JSON.stringify(organisationIds),
    );
    return this.views(rows);
  }

  async findRoomType(establishmentId: string, roomTypeId: string): Promise<RoomTypeView | null> {
    const view = await this.findRoomTypeById(roomTypeId);
    return view && view.establishmentId === establishmentId ? view : null;
  }

  async findRoomTypeById(roomTypeId: string): Promise<RoomTypeView | null> {
    const rows = await this.database.all<RoomTypeWithEstablishmentRow>(
      `${ROOM_TYPES_WITH_ESTABLISHMENT} WHERE t.id = ?`,
      roomTypeId,
    );
    const [view] = await this.roomTypeViews(rows);
    return view ?? null;
  }

  async findRoomTypeOfUnit(listingId: string): Promise<RoomTypeView | null> {
    const unit = await this.database.get<{ room_type_id: string }>(
      'SELECT room_type_id FROM room_type_units WHERE listing_id = ?',
      listingId,
    );
    return unit ? this.findRoomTypeById(unit.room_type_id) : null;
  }

  async findPublishedRoomTypes(place: RoomTypePlace, guests: number): Promise<RoomTypeView[]> {
    // The area is a BETWEEN on the establishment's two columns, inclusive at both edges; an establishment with no place is NULL there
    // and never in an area. The city is matched in JavaScript, so that its case folds the same way beyond ASCII, as the listings' search
    // does.
    const area = place.area;
    const rows = await this.database.all<RoomTypeWithEstablishmentRow>(
      `${ROOM_TYPES_WITH_ESTABLISHMENT} WHERE e.status = 'published' AND t.capacity >= ?
        ${area ? 'AND e.latitude BETWEEN ? AND ? AND e.longitude BETWEEN ? AND ?' : ''}
        ORDER BY t.currency COLLATE "C" ASC, t.nightly_price ASC, t.id COLLATE "C" ASC`,
      guests,
      ...(area ? [area.south, area.north, area.west, area.east] : []),
    );
    const wanted = place.city?.toLowerCase() ?? null;
    return this.roomTypeViews(rows.filter(row => wanted === null || row.city.toLowerCase() === wanted));
  }

  /** The establishments as read models, each with its room types in the order they were added and their units counted. */
  private async views(rows: EstablishmentRow[]): Promise<EstablishmentView[]> {
    if (rows.length === 0) return [];
    const types = await this.database.all<RoomTypeRow>(
      `SELECT * FROM room_types WHERE establishment_id IN (SELECT value FROM json_array_elements_text(?::json)) ORDER BY seq`,
      JSON.stringify(rows.map(row => row.id)),
    );
    const units = await unitsOf(
      this.database,
      types.map(type => type.id),
    );
    return rows.map(row => {
      const s = establishmentSnapshotOf(row);
      return {
        id: s.id,
        organisationId: s.organisationId,
        name: s.name,
        description: s.description,
        address: s.address,
        receptionHours: s.receptionHours,
        city: s.city,
        country: s.country,
        currency: s.currency,
        location: s.location,
        status: s.status,
        language: s.language,
        translations: s.translations,
        roomTypes: types
          .filter(type => type.establishment_id === row.id)
          .map(type => ({
            id: type.id,
            name: type.name,
            description: type.description,
            capacity: type.capacity,
            nightlyPrice: type.nightly_price,
            currency: type.currency,
            units: (units.get(type.id) ?? []).length,
            language: type.language ?? null,
            translations: JSON.parse(type.translations_json ?? '[]'),
          })),
      };
    });
  }

  private async roomTypeViews(rows: RoomTypeWithEstablishmentRow[]): Promise<RoomTypeView[]> {
    const units = await unitsOf(
      this.database,
      rows.map(row => row.id),
    );
    return rows.map(row => ({
      id: row.id,
      establishmentId: row.establishment_id,
      establishmentName: row.establishment_name,
      organisationId: row.organisation_id,
      establishmentStatus: row.establishment_status === 'published' ? 'published' : 'draft',
      city: row.city,
      country: row.country,
      location:
        row.latitude === null || row.longitude === null ? null : { latitude: row.latitude, longitude: row.longitude },
      name: row.name,
      description: row.description,
      capacity: row.capacity,
      nightlyPrice: row.nightly_price,
      currency: row.currency,
      unitIds: units.get(row.id) ?? [],
      language: row.language ?? null,
      translations: JSON.parse(row.translations_json ?? '[]'),
    }));
  }
}

const ROOM_TYPES_WITH_ESTABLISHMENT = `
  SELECT t.*, e.name AS establishment_name, e.status AS establishment_status, e.latitude, e.longitude
    FROM room_types t JOIN establishments e ON e.id = t.establishment_id`;
