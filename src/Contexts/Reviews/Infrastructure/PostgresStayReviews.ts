import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { addDays, REVIEW_WINDOW_DAYS } from '@Contexts/Reviews/Domain/StayReview/ReviewWindow';
import { IStayReviewQueries } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewQueries';
import { IStayReviewRepository } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewRepository';
import { StayReviewSnapshot } from '@Contexts/Reviews/Domain/StayReview/DTOs';
import { StayReviewReadModel } from '@Contexts/Reviews/Domain/StayReview/StayReviewReadModels';
import { StayReviews } from '@Contexts/Reviews/Domain/StayReview/StayReviews';

/** One row a review. The booking is unique: a stay has one review, and a second write under the same booking conflicts (ADR 59). */
export const STAY_REVIEWS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS stay_reviews (
    seq BIGSERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    booking_id TEXT NOT NULL UNIQUE,
    listing_id TEXT NOT NULL,
    author_id TEXT NOT NULL,
    check_out TEXT NOT NULL,
    cleanliness INTEGER NOT NULL,
    accuracy INTEGER NOT NULL,
    communication INTEGER NOT NULL,
    comment TEXT NOT NULL,
    created_at TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS stay_reviews_by_listing ON stay_reviews (listing_id);
`;

type ReviewRow = {
  id: string;
  booking_id: string;
  listing_id: string;
  author_id: string;
  check_out: string;
  cleanliness: number;
  accuracy: number;
  communication: number;
  comment: string;
  created_at: string;
  version: number;
};

function toSnapshot(row: ReviewRow): StayReviewSnapshot {
  return {
    id: row.id,
    bookingId: row.booking_id,
    listingId: row.listing_id,
    authorId: row.author_id,
    checkOut: row.check_out,
    cleanliness: row.cleanliness,
    accuracy: row.accuracy,
    communication: row.communication,
    comment: row.comment,
    createdAt: row.created_at,
    version: row.version,
  };
}

function toReadModel(row: ReviewRow): StayReviewReadModel {
  const s = toSnapshot(row);
  return {
    id: s.id,
    bookingId: s.bookingId,
    listingId: s.listingId,
    authorId: s.authorId,
    checkOut: s.checkOut,
    cleanliness: s.cleanliness,
    accuracy: s.accuracy,
    communication: s.communication,
    comment: s.comment,
    createdAt: s.createdAt,
  };
}

/** The reviews in the database, written at version 0 and stored at 1. */
export class PostgresStayReviews implements IStayReviewRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('reviews', STAY_REVIEWS_SCHEMA);
  }

  async findByBooking(bookingId: string): Promise<StayReviews | null> {
    const row = await this.database.get<ReviewRow>('SELECT * FROM stay_reviews WHERE booking_id = ?', bookingId);
    return row ? StayReviews.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(review: StayReviews): Promise<IResult<undefined>> {
    const s = review.toSnapshot();
    try {
      if (review.version !== 0) {
        return Result.fail(new ConcurrencyConflictException('Reviews', 'A review is not changed', { id: s.id }));
      }
      const changes = await this.database.run(
        'INSERT INTO stay_reviews (id, booking_id, listing_id, author_id, check_out, cleanliness, accuracy, communication, comment, created_at, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1) ON CONFLICT (booking_id) DO NOTHING',
        s.id,
        s.bookingId,
        s.listingId,
        s.authorId,
        s.checkOut,
        s.cleanliness,
        s.accuracy,
        s.communication,
        s.comment,
        s.createdAt,
      );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Reviews', 'A review was made under this write', { bookingId: s.bookingId }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

/** The reviews as the screens read them (ADR 59). */
export class PostgresStayReviewQueries implements IStayReviewQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findByBooking(bookingId: string): Promise<StayReviewReadModel | null> {
    const row = await this.database.get<ReviewRow>('SELECT * FROM stay_reviews WHERE booking_id = ?', bookingId);
    return row ? toReadModel(row) : null;
  }

  /** Published on `today` when its check-out is before the day 14 days back: its window has closed. */
  async findPublishedByListing(listingId: string, today: string): Promise<StayReviewReadModel[]> {
    const rows = await this.database.all<ReviewRow>(
      `SELECT * FROM stay_reviews WHERE listing_id = ? AND check_out < ?
       ORDER BY created_at COLLATE "C" DESC, seq DESC`,
      listingId,
      addDays(today, -REVIEW_WINDOW_DAYS),
    );
    return rows.map(toReadModel);
  }
}
