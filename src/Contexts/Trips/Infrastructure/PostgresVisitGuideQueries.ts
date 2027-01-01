import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { VisitGuideSnapshot } from '@Contexts/Trips/Domain/VisitGuide/DTOs';
import { IVisitGuideQueries } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideQueries';
import { GuideRatingView, SharedGuideCard, VisitGuideSummary } from '@Contexts/Trips/Domain/VisitGuide/ReadModels';

import { VisitGuideRow, visitGuideSnapshotOf } from './PostgresVisitGuides';
import {
  GUIDE_PROGRESS_SCHEMA,
  SHARED_GUIDES_SCHEMA,
  VISIT_GUIDE_OWNER_SCHEMA,
  VISIT_GUIDE_SHARE_SCHEMA,
  VISIT_GUIDES_SCHEMA,
} from './TripsSchema';

type SharedRow = {
  id: string;
  language: string;
  title: string;
  steps: number;
  minutes: number;
  voiced: boolean;
  created_by: string;
  average: string | null;
  count: number;
};

/** An average of stars, to one decimal; none before anyone rated. */
const averageOf = (value: string | number | null): number | null =>
  value === null ? null : Math.round(Number(value) * 10) / 10;

type SummaryRow = {
  id: string;
  visit_id: string;
  language: string;
  title: string;
  steps: number;
  minutes: number;
  version: number;
  step_ids: string[];
};

/** The guides in the database, as their readers read them (ADR 238): a trip's read only their summaries, never their text. */
export class PostgresVisitGuideQueries implements IVisitGuideQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('trips', VISIT_GUIDES_SCHEMA);
    database.declare('trips', VISIT_GUIDE_SHARE_SCHEMA);
    database.declare('trips', SHARED_GUIDES_SCHEMA);
    database.declare('trips', GUIDE_PROGRESS_SCHEMA);
    database.declare('trips', VISIT_GUIDE_OWNER_SCHEMA);
  }

  async findByVisit(visitId: string): Promise<VisitGuideSnapshot | null> {
    const row = await this.database.get<VisitGuideRow>(
      'SELECT * FROM visit_guides WHERE visit_id = ? AND retired_at IS NULL',
      visitId,
    );
    return row ? visitGuideSnapshotOf(row) : null;
  }

  async takenByVisit(visitId: string): Promise<VisitGuideSnapshot | null> {
    const row = await this.database.get<VisitGuideRow>(
      'SELECT g.* FROM taken_guides t JOIN visit_guides g ON g.id = t.guide_id WHERE t.visit_id = ?',
      visitId,
    );
    return row ? visitGuideSnapshotOf(row) : null;
  }

  async sharedOf(
    sourceId: string,
    exceptTripId: string,
  ): Promise<(Omit<SharedGuideCard, 'author'> & { authorId: string })[]> {
    const rows = await this.database.all<SharedRow>(
      `SELECT g.id, g.content->>'language' AS language, g.content->>'title' AS title,
              jsonb_array_length(g.content->'steps') AS steps, (g.content->>'minutes')::int AS minutes,
              EXISTS (SELECT 1 FROM jsonb_array_elements(g.voices) v WHERE v->>'file' IS NOT NULL) AS voiced,
              g.created_by, r.average, coalesce(r.count, 0)::int AS count
       FROM visit_guides g
       LEFT JOIN (SELECT guide_id, avg(stars) AS average, count(*) AS count FROM guide_ratings GROUP BY guide_id) r
         ON r.guide_id = g.id
       WHERE g.source_id = ? AND g.shared_at IS NOT NULL AND g.retired_at IS NULL AND g.trip_id <> ?
       ORDER BY r.average DESC NULLS LAST, coalesce(r.count, 0) DESC, g.shared_at, g.seq
       LIMIT 20`,
      sourceId,
      exceptTripId,
    );
    return rows.map(r => ({
      guideId: r.id,
      language: r.language,
      title: r.title,
      steps: r.steps,
      minutes: r.minutes,
      voiced: r.voiced,
      authorId: r.created_by,
      rating: { average: averageOf(r.average), count: r.count },
    }));
  }

  async ratingOf(guideId: string, accountId: string): Promise<GuideRatingView & { stars: number | null }> {
    const row = await this.database.get<{ average: string | null; count: number; stars: number | null }>(
      `SELECT avg(stars) AS average, count(*)::int AS count,
              max(stars) FILTER (WHERE account_id = ?) AS stars
       FROM guide_ratings WHERE guide_id = ?`,
      accountId,
      guideId,
    );
    return { average: averageOf(row?.average ?? null), count: row?.count ?? 0, stars: row?.stars ?? null };
  }

  async summariesOfAgenda(
    ownerId: string,
  ): Promise<Map<string, Omit<VisitGuideSummary, 'completedSteps'> & { stepIds: string[] }>> {
    const rows = await this.database.all<SummaryRow>(
      `SELECT id, visit_id, content->>'language' AS language, content->>'title' AS title,
              jsonb_array_length(content->'steps') AS steps,
              (SELECT jsonb_agg(s->>'id') FROM jsonb_array_elements(content->'steps') s) AS step_ids, (content->>'minutes')::int AS minutes, version
       FROM visit_guides WHERE owner_id = ? AND retired_at IS NULL`,
      ownerId,
    );
    return summariesOf(rows);
  }

  async summariesOfTrip(
    tripId: string,
  ): Promise<Map<string, Omit<VisitGuideSummary, 'completedSteps'> & { stepIds: string[] }>> {
    const rows = await this.database.all<SummaryRow>(
      `SELECT id, visit_id, content->>'language' AS language, content->>'title' AS title,
              jsonb_array_length(content->'steps') AS steps,
              (SELECT jsonb_agg(s->>'id') FROM jsonb_array_elements(content->'steps') s) AS step_ids, (content->>'minutes')::int AS minutes, version
       FROM visit_guides WHERE trip_id = ? AND retired_at IS NULL
       UNION ALL
       SELECT g.id, t.visit_id, g.content->>'language', g.content->>'title', jsonb_array_length(g.content->'steps'),
              (SELECT jsonb_agg(s->>'id') FROM jsonb_array_elements(g.content->'steps') s), (g.content->>'minutes')::int, g.version
       FROM taken_guides t JOIN visit_guides g ON g.id = t.guide_id WHERE t.trip_id = ?`,
      tripId,
      tripId,
    );
    return summariesOf(rows);
  }
}

function summariesOf(
  rows: SummaryRow[],
): Map<string, Omit<VisitGuideSummary, 'completedSteps'> & { stepIds: string[] }> {
  return new Map(
    rows.map(r => [
      r.visit_id,
      {
        guideId: r.id,
        language: r.language,
        title: r.title,
        steps: r.steps,
        minutes: r.minutes,
        version: r.version,
        stepIds: r.step_ids ?? [],
      },
    ]),
  );
}
