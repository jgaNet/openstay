import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { GuideRating } from '@Contexts/Trips/Domain/GuideRating/GuideRating';
import { IGuideRatingRepository } from '@Contexts/Trips/Domain/GuideRating/Ports/IGuideRatingRepository';
import { ITakenGuideRepository } from '@Contexts/Trips/Domain/TakenGuide/Ports/ITakenGuideRepository';
import { TakenGuide } from '@Contexts/Trips/Domain/TakenGuide/TakenGuide';

import { SHARED_GUIDES_SCHEMA } from './TripsSchema';

type TakenRow = {
  id: string;
  trip_id: string;
  visit_id: string;
  guide_id: string;
  taken_by: string;
  taken_at: string;
  version: number;
};

const takenOf = (row: TakenRow): TakenGuide =>
  TakenGuide.fromSnapshot({
    id: row.id,
    version: row.version,
    tripId: row.trip_id,
    visitId: row.visit_id,
    guideId: row.guide_id,
    takenBy: row.taken_by,
    takenAt: row.taken_at,
  });

const conflict = (what: string, id: string) =>
  Result.fail(new ConcurrencyConflictException('Trips', `The ${what} changed since it was read`, { id }));

/** The visits that follow a shared guide, in the database (ADR 242), saved at the version they were read at. */
export class PostgresTakenGuides implements ITakenGuideRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('trips', SHARED_GUIDES_SCHEMA);
  }

  async findByVisit(visitId: string): Promise<TakenGuide | null> {
    const row = await this.database.get<TakenRow>('SELECT * FROM taken_guides WHERE visit_id = ?', visitId);
    return row ? takenOf(row) : null;
  }

  async findByTrip(tripId: string): Promise<TakenGuide[]> {
    const rows = await this.database.all<TakenRow>('SELECT * FROM taken_guides WHERE trip_id = ? ORDER BY seq', tripId);
    return rows.map(takenOf);
  }

  async isTaken(guideId: string): Promise<boolean> {
    const row = await this.database.get<{ n: number }>(
      'SELECT count(*)::int AS n FROM taken_guides WHERE guide_id = ?',
      guideId,
    );
    return (row?.n ?? 0) > 0;
  }

  async save(taken: TakenGuide): Promise<IResult<undefined>> {
    const s = taken.toSnapshot();
    let changes: number;
    if (taken.left) {
      if (s.version === 0) return Result.ok(undefined);
      changes = await this.database.run('DELETE FROM taken_guides WHERE id = ? AND version = ?', s.id, s.version);
    } else if (s.version === 0) {
      changes = await this.database.run(
        `INSERT INTO taken_guides (id, trip_id, visit_id, guide_id, taken_by, taken_at, version)
         VALUES (?, ?, ?, ?, ?, ?, 1) ON CONFLICT DO NOTHING`,
        s.id,
        s.tripId,
        s.visitId,
        s.guideId,
        s.takenBy,
        s.takenAt,
      );
    } else {
      changes = await this.database.run(
        'UPDATE taken_guides SET version = ? WHERE id = ? AND version = ?',
        s.version + 1,
        s.id,
        s.version,
      );
    }
    return changes === 0 ? conflict('taken guide', s.id) : Result.ok(undefined);
  }
}

type RatingRow = { id: string; guide_id: string; account_id: string; stars: number; rated_at: string; version: number };

/** The stars travellers gave the shared guides they took, in the database (ADR 242), saved at the version they were read at. */
export class PostgresGuideRatings implements IGuideRatingRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('trips', SHARED_GUIDES_SCHEMA);
  }

  async find(guideId: string, accountId: string): Promise<GuideRating | null> {
    const row = await this.database.get<RatingRow>(
      'SELECT * FROM guide_ratings WHERE guide_id = ? AND account_id = ?',
      guideId,
      accountId,
    );
    return row
      ? GuideRating.fromSnapshot({
          id: row.id,
          version: row.version,
          guideId: row.guide_id,
          accountId: row.account_id,
          stars: row.stars,
          ratedAt: row.rated_at,
        })
      : null;
  }

  async save(rating: GuideRating): Promise<IResult<undefined>> {
    const s = rating.toSnapshot();
    const changes =
      s.version === 0
        ? await this.database.run(
            `INSERT INTO guide_ratings (id, guide_id, account_id, stars, rated_at, version)
             VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT DO NOTHING`,
            s.id,
            s.guideId,
            s.accountId,
            s.stars,
            s.ratedAt,
          )
        : await this.database.run(
            'UPDATE guide_ratings SET stars = ?, rated_at = ?, version = ? WHERE id = ? AND version = ?',
            s.stars,
            s.ratedAt,
            s.version + 1,
            s.id,
            s.version,
          );
    return changes === 0 ? conflict('rating', s.id) : Result.ok(undefined);
  }
}
