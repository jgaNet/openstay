import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { EstablishmentSnapshot, EstablishmentStatus } from '@Contexts/Hotels/Domain/Establishment/DTOs';
import { Establishment } from '@Contexts/Hotels/Domain/Establishment/Establishment';
import { IEstablishmentRepository } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentRepository';

import { HOTELS_SCHEMA } from './HotelsSchema';

/** One establishment row, as the database keeps it. */
export type EstablishmentRow = {
  id: string;
  organisation_id: string;
  host_id: string;
  name: string;
  description: string;
  address: string;
  reception_from: string | null;
  reception_to: string | null;
  city: string;
  country: string;
  currency: string;
  status: EstablishmentStatus;
  opened_at: string;
  published_at: string | null;
  latitude: number | null;
  longitude: number | null;
  language: string | null;
  translations_json: string | null;
  version: number;
};

/** A row as the establishment it was saved as, with its version. */
export function establishmentSnapshotOf(row: EstablishmentRow): EstablishmentSnapshot {
  return {
    id: row.id,
    version: row.version,
    organisationId: row.organisation_id,
    hostId: row.host_id,
    name: row.name,
    description: row.description,
    address: row.address,
    receptionHours:
      row.reception_from === null || row.reception_to === null
        ? null
        : { from: row.reception_from, to: row.reception_to },
    city: row.city,
    country: row.country,
    currency: row.currency,
    status: row.status,
    openedAt: row.opened_at,
    publishedAt: row.published_at,
    location:
      row.latitude === null || row.longitude === null ? null : { latitude: row.latitude, longitude: row.longitude },
    language: row.language ?? null,
    translations: JSON.parse(row.translations_json ?? '[]'),
  };
}

/** The establishments in the database, saved at the version they were read at (CONC-OPTIMISTIC). */
export class PostgresEstablishments implements IEstablishmentRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('hotels', HOTELS_SCHEMA);
  }

  async findById(id: string): Promise<Establishment | null> {
    const row = await this.database.get<EstablishmentRow>('SELECT * FROM establishments WHERE id = ?', id);
    return row ? Establishment.fromSnapshot(establishmentSnapshotOf(row)) : null;
  }

  async save(establishment: Establishment): Promise<IResult<undefined>> {
    const s = establishment.toSnapshot();
    const hours = [s.receptionHours?.from ?? null, s.receptionHours?.to ?? null];
    const point = [s.location?.latitude ?? null, s.location?.longitude ?? null];
    const changes =
      s.version === 0
        ? await this.database.run(
            `INSERT INTO establishments (id, organisation_id, host_id, name, description, address, reception_from, reception_to,
               city, country, currency, status, opened_at, published_at, latitude, longitude, language, translations_json, version)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
            s.id,
            s.organisationId,
            s.hostId,
            s.name,
            s.description,
            s.address,
            ...hours,
            s.city,
            s.country,
            s.currency,
            s.status,
            s.openedAt,
            s.publishedAt,
            ...point,
            s.language,
            JSON.stringify(s.translations),
          )
        : await this.database.run(
            `UPDATE establishments SET name = ?, description = ?, address = ?, reception_from = ?, reception_to = ?, status = ?,
               published_at = ?, latitude = ?, longitude = ?, language = ?, translations_json = ?, version = ? WHERE id = ? AND version = ?`,
            s.name,
            s.description,
            s.address,
            ...hours,
            s.status,
            s.publishedAt,
            ...point,
            s.language,
            JSON.stringify(s.translations),
            s.version + 1,
            s.id,
            s.version,
          );
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Hotels', 'The establishment changed since it was read', { id: s.id }),
      );
    }
    return Result.ok(undefined);
  }
}
