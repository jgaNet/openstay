import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { VisitGuideSnapshot } from '@Contexts/Trips/Domain/VisitGuide/DTOs';
import { IVisitGuideQueries } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideQueries';
import { VisitGuideSummary } from '@Contexts/Trips/Domain/VisitGuide/ReadModels';

import { VisitGuideRow, visitGuideSnapshotOf } from './PostgresVisitGuides';
import { VISIT_GUIDES_SCHEMA } from './TripsSchema';

type SummaryRow = {
  id: string;
  visit_id: string;
  language: string;
  title: string;
  steps: number;
  minutes: number;
  version: number;
};

/** The guides in the database, as their readers read them (ADR 238): a trip's read only their summaries, never their text. */
export class PostgresVisitGuideQueries implements IVisitGuideQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('trips', VISIT_GUIDES_SCHEMA);
  }

  async findByVisit(visitId: string): Promise<VisitGuideSnapshot | null> {
    const row = await this.database.get<VisitGuideRow>('SELECT * FROM visit_guides WHERE visit_id = ?', visitId);
    return row ? visitGuideSnapshotOf(row) : null;
  }

  async summariesOfTrip(tripId: string): Promise<Map<string, VisitGuideSummary>> {
    const rows = await this.database.all<SummaryRow>(
      `SELECT id, visit_id, content->>'language' AS language, content->>'title' AS title,
              jsonb_array_length(content->'steps') AS steps, (content->>'minutes')::int AS minutes, version
       FROM visit_guides WHERE trip_id = ?`,
      tripId,
    );
    return new Map(
      rows.map(r => [
        r.visit_id,
        { guideId: r.id, language: r.language, title: r.title, steps: r.steps, minutes: r.minutes, version: r.version },
      ]),
    );
  }
}
