import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ExperienceSnapshot } from '@Contexts/Experiences/Domain/Experience/DTOs';
import { ExperienceSearch, cursorOf, distanceKm } from '@Contexts/Experiences/Domain/Experience/ExperienceSearch';
import { IExperienceQueries } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceQueries';
import {
  ExperienceCardView,
  ExperienceSearchPage,
  ExperienceView,
} from '@Contexts/Experiences/Domain/Experience/ReadModels';

import { EXPERIENCES_SCHEMA } from './ExperiencesSchema';
import { ExperienceRow, experienceSnapshotOf } from './PostgresExperiences';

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
    draftedAt: s.draftedAt,
    publishedAt: s.publishedAt,
  };
}

/**
 * What the readers of experiences read, over the table the aggregates are saved to. A search bounds the box around its point with a
 * BETWEEN on the two columns of the point (no PostGIS), then measures the distance of each experience found and keeps those within the
 * radius, in the search's order.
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
    const { latitude, longitude, category, limit } = search.value;
    const box = search.box;
    const rows = await this.database.all<ExperienceRow>(
      `SELECT * FROM experiences
        WHERE status = 'published' AND latitude BETWEEN ? AND ? AND longitude BETWEEN ? AND ?
        ${category ? 'AND EXISTS (SELECT 1 FROM json_array_elements_text(categories_json::json) c WHERE c = ?)' : ''}`,
      box.south,
      box.north,
      box.west,
      box.east,
      ...(category ? [category] : []),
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
}

function cardOf(row: ExperienceRow, distance: number): ExperienceCardView {
  return {
    id: row.id,
    title: row.title ?? '',
    categories: JSON.parse(row.categories_json),
    city: row.city ?? '',
    country: row.country ?? '',
    accessMode: row.access_mode ?? 'free',
    distanceKm: Math.round(distance * 100) / 100,
  };
}
