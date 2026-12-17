import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { CurrencyCode } from '@SharedKernel/Domain/Money';

import {
  AccessMode,
  BestTime,
  ExperiencePrice,
  ExperienceSnapshot,
  ExperienceStatus,
  ExperienceTranslation,
  OpeningHours,
} from '@Contexts/Experiences/Domain/Experience/DTOs';
import { Experience } from '@Contexts/Experiences/Domain/Experience/Experience';
import { ExperiencePhoto } from '@Contexts/Experiences/Domain/Experience/ExperiencePhoto';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';

import { EXPERIENCES_SCHEMA } from './ExperiencesSchema';

/** One experience row, as the database keeps it. */
export type ExperienceRow = {
  id: string;
  account_id: string;
  organisation_id: string | null;
  status: ExperienceStatus;
  default_language: string | null;
  title: string | null;
  description: string | null;
  categories_json: string;
  latitude: number | null;
  longitude: number | null;
  address: string | null;
  city: string | null;
  country: string | null;
  time_zone: string | null;
  access_mode: AccessMode | null;
  booking_url: string | null;
  opening_hours_json: string | null;
  best_times_json: string;
  photos_json: string;
  translations_json: string;
  price_free: boolean | null;
  price_per_adult: number | null;
  price_per_child: number | null;
  price_currency: string | null;
  drafted_at: string;
  published_at: string | null;
  unpublished_at: string | null;
  archived_at: string | null;
  suspended_at: string | null;
  version: number;
};

/** The indicative price of a row, or null when it was never priced. */
export function priceOf(row: ExperienceRow): ExperiencePrice | null {
  if (row.price_free === null) return null;
  if (row.price_free) return { free: true };
  return {
    free: false,
    perAdult: row.price_per_adult!,
    perChild: row.price_per_child,
    currency: row.price_currency as CurrencyCode,
  };
}

/** A row as the experience it was saved as, with its version. */
export function experienceSnapshotOf(row: ExperienceRow): ExperienceSnapshot {
  return {
    id: row.id,
    version: row.version,
    accountId: row.account_id,
    organisationId: row.organisation_id,
    status: row.status,
    description:
      row.default_language === null || row.title === null || row.description === null
        ? null
        : {
            defaultLanguage: row.default_language,
            title: row.title,
            description: row.description,
            categories: JSON.parse(row.categories_json),
          },
    place:
      row.latitude === null ||
      row.longitude === null ||
      row.address === null ||
      row.city === null ||
      row.country === null ||
      row.time_zone === null
        ? null
        : {
            latitude: row.latitude,
            longitude: row.longitude,
            address: row.address,
            city: row.city,
            country: row.country,
            timeZone: row.time_zone,
          },
    access: row.access_mode === null ? null : { mode: row.access_mode, bookingUrl: row.booking_url },
    openingHours: row.opening_hours_json === null ? null : (JSON.parse(row.opening_hours_json) as OpeningHours),
    bestTimes: JSON.parse(row.best_times_json) as BestTime[],
    photos: JSON.parse(row.photos_json) as ExperiencePhoto[],
    translations: JSON.parse(row.translations_json) as ExperienceTranslation[],
    price: priceOf(row),
    draftedAt: row.drafted_at,
    publishedAt: row.published_at,
    unpublishedAt: row.unpublished_at,
    archivedAt: row.archived_at,
    suspendedAt: row.suspended_at,
  };
}

/** The values of a snapshot in the order of the columns after `status`, as both the insert and the update write them. */
function columnsOf(s: ExperienceSnapshot): unknown[] {
  return [
    s.status,
    s.description?.defaultLanguage ?? null,
    s.description?.title ?? null,
    s.description?.description ?? null,
    JSON.stringify(s.description?.categories ?? []),
    s.place?.latitude ?? null,
    s.place?.longitude ?? null,
    s.place?.address ?? null,
    s.place?.city ?? null,
    s.place?.country ?? null,
    s.place?.timeZone ?? null,
    s.access?.mode ?? null,
    s.access?.bookingUrl ?? null,
    s.openingHours === null ? null : JSON.stringify(s.openingHours),
    JSON.stringify(s.bestTimes),
    JSON.stringify(s.photos),
    JSON.stringify(s.translations),
    s.price === null ? null : s.price.free,
    s.price && !s.price.free ? s.price.perAdult : null,
    s.price && !s.price.free ? s.price.perChild : null,
    s.price && !s.price.free ? s.price.currency : null,
    s.publishedAt,
    s.unpublishedAt,
    s.archivedAt,
    s.suspendedAt,
  ];
}

/** The experiences in the database, saved at the version they were read at (CONC-OPTIMISTIC). */
export class PostgresExperiences implements IExperienceRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('experiences', EXPERIENCES_SCHEMA);
  }

  async findById(id: string): Promise<Experience | null> {
    const row = await this.database.get<ExperienceRow>('SELECT * FROM experiences WHERE id = ?', id);
    return row ? Experience.fromSnapshot(experienceSnapshotOf(row)) : null;
  }

  async findOwnBy(accountId: string): Promise<Experience[]> {
    const rows = await this.database.all<ExperienceRow>(
      'SELECT * FROM experiences WHERE account_id = ? AND organisation_id IS NULL ORDER BY seq',
      accountId,
    );
    return rows.map(row => Experience.fromSnapshot(experienceSnapshotOf(row)));
  }

  async save(experience: Experience): Promise<IResult<undefined>> {
    const s = experience.toSnapshot();
    const changes =
      s.version === 0
        ? await this.database.run(
            `INSERT INTO experiences (id, account_id, organisation_id, drafted_at, status, default_language, title, description,
               categories_json, latitude, longitude, address, city, country, time_zone, access_mode, booking_url, opening_hours_json,
               best_times_json, photos_json, translations_json, price_free, price_per_adult, price_per_child, price_currency,
               published_at, unpublished_at, archived_at, suspended_at, version)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
             ON CONFLICT (id) DO NOTHING`,
            s.id,
            s.accountId,
            s.organisationId,
            s.draftedAt,
            ...columnsOf(s),
          )
        : await this.database.run(
            `UPDATE experiences SET status = ?, default_language = ?, title = ?, description = ?, categories_json = ?, latitude = ?,
               longitude = ?, address = ?, city = ?, country = ?, time_zone = ?, access_mode = ?, booking_url = ?, opening_hours_json = ?,
               best_times_json = ?, photos_json = ?, translations_json = ?, price_free = ?, price_per_adult = ?, price_per_child = ?,
               price_currency = ?, published_at = ?, unpublished_at = ?, archived_at = ?, suspended_at = ?,
               version = ? WHERE id = ? AND version = ?`,
            ...columnsOf(s),
            s.version + 1,
            s.id,
            s.version,
          );
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Experiences', 'The experience changed since it was read', { id: s.id }),
      );
    }
    return Result.ok(undefined);
  }
}
