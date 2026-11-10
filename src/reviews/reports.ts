import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import { clockIso, clockNow } from '../clock';
import { Refusal } from '../errors';
import { REVIEW_NOT_UPHELD } from '../moderation/moderation';
import { inTransaction } from '../transactions';
import { reviewsPublished } from './reviews';

/** The kind of a report of a published review: a review of a stay, or of a guest, named by its id. */
export const REVIEW_REPORT_KIND = 'review';

/** A review as a report finds it: its author, and the booking it is of, with the booking's check-out. */
interface ReviewOf {
  author_id: string;
  booking_id: string;
  check_out: string;
}

/**
 * The reports of published reviews, kept for the administrators to close. Any signed-in account but the review's author reports a
 * published review, once, with a reason; the report changes nothing about the review, which stays as it is for everyone until an
 * administrator acts on it.
 */
export class ReviewReports {
  constructor(private readonly database: Database) {}

  /**
   * Reports a review of a stay or of a guest as `reporterId`, with its reason, and answers the report's id. A review that does not
   * exist, or is not published yet, is a 404 to anyone but its author, since it does not exist for them. The author reports nothing
   * of their own review (403), published or not. An account reports a review once; a second report is a 409. The check and the write
   * share one transaction, so of two reports sent at the same moment, one is written and the other is refused.
   */
  async report(reviewId: string, reporterId: string, reason: string): Promise<string> {
    return inTransaction(this.database, async () => {
      const now = clockNow();
      const review = (await this.database
        .prepare(
          `SELECT x.author_id, x.booking_id, b.check_out FROM (
             SELECT id, author_id, booking_id FROM reviews WHERE id = ?
             UNION ALL
             SELECT id, author_id, booking_id FROM guest_reviews WHERE id = ?
           ) x JOIN bookings b ON b.id = x.booking_id
          WHERE ${REVIEW_NOT_UPHELD('x.id')}`,
        )
        .get(reviewId, reviewId)) as unknown as ReviewOf | undefined;
      if (review === undefined) {
        throw new Refusal(404, 'there is no such review');
      }
      if (review.author_id === reporterId) {
        throw new Refusal(403, 'nobody reports their own review');
      }
      const published = await reviewsPublished(
        this.database,
        { id: review.booking_id, check_out: review.check_out },
        now,
      );
      if (!published) {
        throw new Refusal(404, 'there is no such review');
      }
      const earlier = await this.database
        .prepare('SELECT 1 AS found FROM reports WHERE kind = ? AND target_id = ? AND reporter_id = ?')
        .get(REVIEW_REPORT_KIND, reviewId, reporterId);
      if (earlier !== undefined) {
        throw new Refusal(409, 'a review is reported once');
      }
      const id = randomUUID();
      await this.database
        .prepare('INSERT INTO reports (id, kind, target_id, reporter_id, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, REVIEW_REPORT_KIND, reviewId, reporterId, reason, clockIso());
      return id;
    });
  }
}
