import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ExperienceSnapshot } from '@Contexts/Experiences/Domain/Experience/DTOs';
import { ExperienceSearch, cursorOf, distanceKm } from '@Contexts/Experiences/Domain/Experience/ExperienceSearch';
import { IExperienceQueries } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceQueries';
import {
  ExperienceCardView,
  ExperienceSearchPage,
  ExperienceView,
  ScheduleKind,
  photoViewOf,
} from '@Contexts/Experiences/Domain/Experience/ReadModels';
import { ExperiencePhoto } from '@Contexts/Experiences/Domain/Experience/ExperiencePhoto';
import { OccurrenceView } from '@Contexts/Experiences/Domain/ExperienceOccurrence/ReadModels';

import { EXPERIENCES_SCHEMA } from './ExperiencesSchema';
import { OccurrenceRow } from './PostgresExperienceOccurrences';
import { ExperienceRow, experienceSnapshotOf } from './PostgresExperiences';

/** An experience row as a search finds it: with whether an occurrence was ever scheduled for it. */
type FoundRow = ExperienceRow & { has_occurrences: boolean };

/** An occurrence's row as a reader reads it. */
function occurrenceViewOf(row: OccurrenceRow): OccurrenceView {
  return {
    id: row.id,
    experienceId: row.experience_id,
    start: row.local_start,
    end: row.local_end,
    timeZone: row.time_zone,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    capacity: row.capacity,
    status: row.status,
    cancelledAt: row.cancelled_at,
  };
}

/**
 * Whether a published experience is found on the days `from` to `to` (its parameters: `to`, `from`, `from`, `to`),
 * each read as a local day of its place: a scheduled occurrence on those days; or opening hours with a range on the day of the
 * week of one of them that is not a closed date; or neither an occurrence ever scheduled nor opening hours — found on every date.
 */
const ON_DATES = `AND (
  EXISTS (SELECT 1 FROM experience_occurrences o
           WHERE o.experience_id = e.id AND o.status = 'scheduled'
             AND o.starts_at::timestamptz < ((?::date + 1)::timestamp AT TIME ZONE e.time_zone)
             AND o.ends_at::timestamptz > (?::date::timestamp AT TIME ZONE e.time_zone))
  OR (e.opening_hours_json IS NOT NULL AND EXISTS (
       SELECT 1 FROM generate_series(?::date, ?::date, interval '1 day') AS d(day)
        WHERE jsonb_array_length(e.opening_hours_json::jsonb -> 'week'
                -> ((ARRAY['mon','tue','wed','thu','fri','sat','sun'])[extract(isodow FROM d.day)::int])) > 0
          AND NOT ((e.opening_hours_json::jsonb -> 'closedDates') @> to_jsonb(to_char(d.day, 'YYYY-MM-DD')))))
  OR (e.opening_hours_json IS NULL AND NOT EXISTS (SELECT 1 FROM experience_occurrences o WHERE o.experience_id = e.id))
)`;

/** An experience's snapshot as a reader reads it. */
export function viewOf(s: ExperienceSnapshot): ExperienceView {
  return {
    id: s.id,
    accountId: s.accountId,
    organisationId: s.organisationId,
    status: s.status,
    defaultLanguage: s.description?.defaultLanguage ?? null,
    title: s.description?.title ?? null,
    description: s.description?.description ?? null,
    categories: s.description?.categories ?? [],
    location: s.place ? { ...s.place } : null,
    access: s.access ? { ...s.access } : null,
    openingHours: s.openingHours,
    bestTimes: s.bestTimes,
    photos: s.photos.map(photoViewOf),
    draftedAt: s.draftedAt,
    publishedAt: s.publishedAt,
  };
}

/**
 * What the readers of experiences read, over the table the aggregates are saved to. A search bounds the box around its point with a
 * BETWEEN on the two columns of the point (no PostGIS), then measures the distance of each experience found and keeps those within the
 * radius, in the search's order. A search on dates keeps, among the experiences of the box, those found on its days (ON_DATES), in the
 * same query: the catalogue is never read whole.
 */
export class PostgresExperienceQueries implements IExperienceQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('experiences', EXPERIENCES_SCHEMA);
  }

  async findView(id: string): Promise<ExperienceView | null> {
    const row = await this.database.get<ExperienceRow>('SELECT * FROM experiences WHERE id = ?', id);
    return row ? viewOf(experienceSnapshotOf(row)) : null;
  }

  async findByOrganisers(accountId: string, organisationIds: string[]): Promise<ExperienceView[]> {
    const rows = await this.database.all<ExperienceRow>(
      `SELECT * FROM experiences
        WHERE (organisation_id IS NULL AND account_id = ?)
           OR organisation_id IN (SELECT value FROM json_array_elements_text(?::json))
        ORDER BY drafted_at DESC, id COLLATE "C" ASC`,
      accountId,
      JSON.stringify(organisationIds),
    );
    return rows.map(row => viewOf(experienceSnapshotOf(row)));
  }

  async searchPublished(search: ExperienceSearch): Promise<ExperienceSearchPage> {
    const { latitude, longitude, category, dates, limit } = search.value;
    const box = search.box;
    const rows = await this.database.all<FoundRow>(
      `SELECT e.*, EXISTS (SELECT 1 FROM experience_occurrences o WHERE o.experience_id = e.id) AS has_occurrences
         FROM experiences e
        WHERE e.status = 'published' AND e.latitude BETWEEN ? AND ? AND e.longitude BETWEEN ? AND ?
        ${category ? 'AND EXISTS (SELECT 1 FROM json_array_elements_text(e.categories_json::json) c WHERE c = ?)' : ''}
        ${dates ? ON_DATES : ''}`,
      box.south,
      box.north,
      box.west,
      box.east,
      ...(category ? [category] : []),
      ...(dates ? [dates.to, dates.from, dates.from, dates.to] : []),
    );
    const found = rows
      .map(row => ({
        row,
        distance: distanceKm({ latitude, longitude }, { latitude: row.latitude!, longitude: row.longitude! }),
      }))
      .filter(each => search.takes(each.distance, each.row.id))
      .sort((a, b) => a.distance - b.distance || (a.row.id < b.row.id ? -1 : a.row.id > b.row.id ? 1 : 0));
    const page = found.slice(0, limit);
    const last = page[page.length - 1];
    return {
      experiences: page.map(({ row, distance }) => cardOf(row, distance)),
      nextCursor: found.length > limit && last ? cursorOf({ distanceKm: last.distance, id: last.row.id }) : null,
    };
  }

  async findOccurrences(experienceId: string): Promise<OccurrenceView[]> {
    const rows = await this.database.all<OccurrenceRow>(
      `SELECT * FROM experience_occurrences WHERE experience_id = ?
        ORDER BY starts_at::timestamptz ASC, id COLLATE "C" ASC`,
      experienceId,
    );
    return rows.map(occurrenceViewOf);
  }

  async findNextOccurrences(experienceId: string, now: Date, limit: number): Promise<OccurrenceView[]> {
    const rows = await this.database.all<OccurrenceRow>(
      `SELECT * FROM experience_occurrences
        WHERE experience_id = ? AND status = 'scheduled' AND ends_at::timestamptz > ?::timestamptz
        ORDER BY starts_at::timestamptz ASC, id COLLATE "C" ASC
        LIMIT ?`,
      experienceId,
      now.toISOString(),
      limit,
    );
    return rows.map(occurrenceViewOf);
  }
}

function scheduleOf(row: FoundRow): ScheduleKind {
  if (row.has_occurrences) return 'occurrences';
  return row.opening_hours_json === null ? 'none' : 'opening-hours';
}

function cardOf(row: FoundRow, distance: number): ExperienceCardView {
  const [cover] = JSON.parse(row.photos_json) as ExperiencePhoto[];
  return {
    id: row.id,
    title: row.title ?? '',
    categories: JSON.parse(row.categories_json),
    city: row.city ?? '',
    country: row.country ?? '',
    accessMode: row.access_mode ?? 'free',
    schedule: scheduleOf(row),
    cover: cover ? photoViewOf(cover) : null,
    distanceKm: Math.round(distance * 100) / 100,
  };
}
