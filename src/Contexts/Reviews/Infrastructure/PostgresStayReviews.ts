import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IStayReviewQueries } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewQueries';
import { IStayReviewRepository } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewRepository';
import { ReviewReportSnapshot, StayReviewSnapshot } from '@Contexts/Reviews/Domain/StayReview/DTOs';
import { StayReviewsReadModel } from '@Contexts/Reviews/Domain/StayReview/StayReviewReadModels';
import { StayReviews } from '@Contexts/Reviews/Domain/StayReview/StayReviews';

/**
 * One row per booking: the stay, its traveller's review and its guest review in nullable columns, and the version it is stored at
 * (ADR 60). The booking is unique, so two writers who insert the first row of a stay make one; each later write is an update of the
 * version it was read at.
 */
export const STAY_REVIEWS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS stay_reviews (
    seq BIGSERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    booking_id TEXT NOT NULL UNIQUE,
    listing_id TEXT NOT NULL,
    traveller_id TEXT NOT NULL,
    check_out TEXT NOT NULL,
    traveller_review_id TEXT UNIQUE,
    cleanliness INTEGER,
    accuracy INTEGER,
    communication INTEGER,
    traveller_comment TEXT,
    traveller_created_at TEXT,
    guest_review_id TEXT UNIQUE,
    guest_author_id TEXT,
    guest_rating INTEGER,
    guest_comment TEXT,
    guest_created_at TEXT,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS stay_reviews_by_listing ON stay_reviews (listing_id);
  CREATE INDEX IF NOT EXISTS stay_reviews_by_traveller ON stay_reviews (traveller_id);
  ALTER TABLE stay_reviews ADD COLUMN IF NOT EXISTS reply_text TEXT;
  ALTER TABLE stay_reviews ADD COLUMN IF NOT EXISTS reply_created_at TEXT;
  ALTER TABLE stay_reviews ADD COLUMN IF NOT EXISTS traveller_removed BOOLEAN NOT NULL DEFAULT FALSE;
  ALTER TABLE stay_reviews ADD COLUMN IF NOT EXISTS guest_removed BOOLEAN NOT NULL DEFAULT FALSE;
  ALTER TABLE stay_reviews ADD COLUMN IF NOT EXISTS guest_appreciation TEXT;
  CREATE TABLE IF NOT EXISTS stay_review_reports (
    id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL,
    review_id TEXT NOT NULL,
    reporter_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    reported_at TEXT NOT NULL,
    UNIQUE (review_id, reporter_id)
  );
  CREATE INDEX IF NOT EXISTS stay_review_reports_by_booking ON stay_review_reports (booking_id);
`;

type ReportRow = { id: string; review_id: string; reporter_id: string; reason: string; reported_at: string };

type ReviewRow = {
  id: string;
  booking_id: string;
  listing_id: string;
  traveller_id: string;
  check_out: string;
  traveller_review_id: string | null;
  cleanliness: number | null;
  accuracy: number | null;
  communication: number | null;
  traveller_comment: string | null;
  traveller_created_at: string | null;
  guest_review_id: string | null;
  guest_author_id: string | null;
  guest_rating: number | null;
  guest_comment: string | null;
  guest_created_at: string | null;
  reply_text: string | null;
  reply_created_at: string | null;
  traveller_removed: boolean;
  guest_removed: boolean;
  guest_appreciation: string | null;
  version: number;
};

function toSnapshot(row: ReviewRow, reports: ReviewReportSnapshot[] = []): StayReviewSnapshot {
  return {
    id: row.id,
    bookingId: row.booking_id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    checkOut: row.check_out,
    traveller:
      row.traveller_review_id === null
        ? null
        : {
            id: row.traveller_review_id,
            authorId: row.traveller_id,
            cleanliness: row.cleanliness!,
            accuracy: row.accuracy!,
            communication: row.communication!,
            comment: row.traveller_comment!,
            createdAt: row.traveller_created_at!,
            reply: row.reply_created_at === null ? null : { text: row.reply_text!, createdAt: row.reply_created_at },
            removed: row.traveller_removed,
          },
    guest:
      row.guest_review_id === null
        ? null
        : {
            id: row.guest_review_id,
            authorId: row.guest_author_id!,
            rating: row.guest_rating!,
            comment: row.guest_comment!,
            appreciation: row.guest_appreciation,
            createdAt: row.guest_created_at!,
            removed: row.guest_removed,
          },
    reports,
    version: row.version,
  };
}

function toReadModel(row: ReviewRow): StayReviewsReadModel {
  const s = toSnapshot(row);
  return {
    bookingId: s.bookingId,
    listingId: s.listingId,
    travellerId: s.travellerId,
    checkOut: s.checkOut,
    traveller: s.traveller && { ...s.traveller, bookingId: s.bookingId },
    guest: s.guest && { ...s.guest, bookingId: s.bookingId },
  };
}

/** The reviews in the database: read as aggregates, and written at the version they were read at (CONC-OPTIMISTIC). */
export class PostgresStayReviews implements IStayReviewRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('reviews', STAY_REVIEWS_SCHEMA);
  }

  async findByBooking(bookingId: string): Promise<StayReviews | null> {
    const row = await this.database.get<ReviewRow>('SELECT * FROM stay_reviews WHERE booking_id = ?', bookingId);
    return row ? this.#aggregateOf(row) : null;
  }

  async findByReview(reviewId: string): Promise<StayReviews | null> {
    const row = await this.database.get<ReviewRow>(
      'SELECT * FROM stay_reviews WHERE traveller_review_id = ? OR guest_review_id = ?',
      reviewId,
      reviewId,
    );
    return row ? this.#aggregateOf(row) : null;
  }

  /** The stay's row with its reports, read as the aggregate they make; the reports are kept in the order they were made. */
  async #aggregateOf(row: ReviewRow): Promise<StayReviews> {
    const reports = await this.database.all<ReportRow>(
      `SELECT id, review_id, reporter_id, reason, reported_at FROM stay_review_reports
       WHERE booking_id = ? ORDER BY reported_at COLLATE "C", id`,
      row.booking_id,
    );
    return StayReviews.fromSnapshot(
      toSnapshot(
        row,
        reports.map(each => ({
          id: each.id,
          reviewId: each.review_id,
          reporterId: each.reporter_id,
          reason: each.reason,
          reportedAt: each.reported_at,
        })),
      ),
    );
  }

  async save(reviews: StayReviews): Promise<IResult<undefined>> {
    const s = reviews.toSnapshot();
    const t = s.traveller;
    const g = s.guest;
    const columns = [
      s.id,
      s.bookingId,
      s.listingId,
      s.travellerId,
      s.checkOut,
      t?.id ?? null,
      t?.cleanliness ?? null,
      t?.accuracy ?? null,
      t?.communication ?? null,
      t?.comment ?? null,
      t?.createdAt ?? null,
      g?.id ?? null,
      g?.authorId ?? null,
      g?.rating ?? null,
      g?.comment ?? null,
      g?.createdAt ?? null,
      t?.reply?.text ?? null,
      t?.reply?.createdAt ?? null,
      t?.removed ?? false,
      g?.removed ?? false,
      g?.appreciation ?? null,
    ];
    try {
      const changes =
        s.version === 0
          ? await this.database.run(
              `INSERT INTO stay_reviews (id, booking_id, listing_id, traveller_id, check_out, traveller_review_id, cleanliness,
                 accuracy, communication, traveller_comment, traveller_created_at, guest_review_id, guest_author_id, guest_rating,
                 guest_comment, guest_created_at, reply_text, reply_created_at, traveller_removed, guest_removed, guest_appreciation,
                 version)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
               ON CONFLICT (booking_id) DO NOTHING`,
              ...columns,
            )
          : await this.database.run(
              `UPDATE stay_reviews SET id = ?, booking_id = ?, listing_id = ?, traveller_id = ?, check_out = ?,
                 traveller_review_id = ?, cleanliness = ?, accuracy = ?, communication = ?, traveller_comment = ?,
                 traveller_created_at = ?, guest_review_id = ?, guest_author_id = ?, guest_rating = ?, guest_comment = ?,
                 guest_created_at = ?, reply_text = ?, reply_created_at = ?, traveller_removed = ?, guest_removed = ?,
                 guest_appreciation = ?, version = ?
               WHERE booking_id = ? AND version = ?`,
              ...columns,
              s.version + 1,
              s.bookingId,
              s.version,
            );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Reviews', 'The reviews of the stay changed since they were read', {
            bookingId: s.bookingId,
          }),
        );
      }
      // A report is stored with the stay's reviews; the unique (review, reporter) refuses a second one a concurrent writer made.
      for (const each of s.reports) {
        await this.database.run(
          `INSERT INTO stay_review_reports (id, booking_id, review_id, reporter_id, reason, reported_at)
           VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
          each.id,
          s.bookingId,
          each.reviewId,
          each.reporterId,
          each.reason,
          each.reportedAt,
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

/** The reviews as the screens read them (ADR 60). */
export class PostgresStayReviewQueries implements IStayReviewQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findByBooking(bookingId: string): Promise<StayReviewsReadModel | null> {
    const row = await this.database.get<ReviewRow>('SELECT * FROM stay_reviews WHERE booking_id = ?', bookingId);
    return row ? toReadModel(row) : null;
  }

  async findByListing(listingId: string): Promise<StayReviewsReadModel[]> {
    const rows = await this.database.all<ReviewRow>(
      `SELECT * FROM stay_reviews WHERE listing_id = ? AND traveller_review_id IS NOT NULL
       ORDER BY traveller_created_at COLLATE "C" DESC, seq DESC`,
      listingId,
    );
    return rows.map(toReadModel);
  }

  async findByListings(listingIds: string[]): Promise<StayReviewsReadModel[]> {
    if (listingIds.length === 0) return [];
    const marks = listingIds.map(() => '?').join(', ');
    const rows = await this.database.all<ReviewRow>(
      `SELECT * FROM stay_reviews WHERE listing_id IN (${marks}) AND traveller_review_id IS NOT NULL`,
      ...listingIds,
    );
    return rows.map(toReadModel);
  }

  async findByTraveller(travellerId: string): Promise<StayReviewsReadModel[]> {
    const rows = await this.database.all<ReviewRow>(
      `SELECT * FROM stay_reviews WHERE traveller_id = ? AND guest_review_id IS NOT NULL
       ORDER BY guest_created_at COLLATE "C" DESC, seq DESC`,
      travellerId,
    );
    return rows.map(toReadModel);
  }
}
