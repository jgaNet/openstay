import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import { Bookings } from '../bookings/bookings';
import { clockIso, clockNow } from '../clock';
import { DAY_MS, dateText } from '../dates';
import { Refusal } from '../errors';
import { REVIEW_NOT_UPHELD } from '../moderation/moderation';
import { inTransaction } from '../transactions';
import { checkText } from './rules';
import { REVIEW_WINDOW_DAYS, reviewsPublished, windowClosed } from './reviews';

/** What a host, or a manager of the listing's organisation, sends as the review of a guest: a rating and a comment. */
export interface GuestReviewInput {
  rating: number;
  comment: string;
}

/**
 * A review of a guest as the API answers it: written by `authorId`, the host or a manager, on the booking `bookingId`, at
 * `createdAt`.
 */
export interface GuestReview {
  id: string;
  bookingId: string;
  authorId: string;
  rating: number;
  comment: string;
  createdAt: string;
}

interface GuestReviewRow {
  id: string;
  booking_id: string;
  author_id: string;
  rating: number;
  comment: string;
  created_at: string;
}

function toGuestReview(row: GuestReviewRow): GuestReview {
  return {
    id: row.id,
    bookingId: row.booking_id,
    authorId: row.author_id,
    rating: row.rating,
    comment: row.comment,
    createdAt: row.created_at,
  };
}

/**
 * The reviews hosts write of their guests. The host of a stay's listing, or a manager of its organisation, reviews the traveller of
 * a stay that took place, once, from the day after its check-out up to `REVIEW_WINDOW_DAYS` after it. The review never changes. Its
 * publication is shared with the traveller's review of the same stay (see `reviewsPublished`): both are published together.
 */
export class GuestReviews {
  constructor(
    private readonly database: Database,
    private readonly bookings: Bookings,
  ) {}

  /**
   * Writes the review of the traveller of a stay, and answers its id. Only the host of its listing, or a manager of its
   * organisation, may write it: anyone else who may see the booking is refused (403), and anyone else gets a 404. A stay already
   * reviewed by its host is refused (409), and so is one that did not take place (see `Bookings.tookPlace`), or whose window is
   * past. A comment that breaks a review rule is refused (422, naming the rule) after the caller's check and before the state checks,
   * and nothing is written. The check and the write share one transaction, so of two reviews sent at the same moment, one is written
   * and the other is refused.
   */
  async write(bookingId: string, callerId: string, input: GuestReviewInput): Promise<string> {
    const id = randomUUID();
    await inTransaction(this.database, async () => {
      const now = clockNow();
      const row = await this.bookings.visible(bookingId, callerId);
      if (!(await this.bookings.decides(row, callerId))) {
        throw new Refusal(403, 'only the host or a manager of the listing reviews its guest');
      }
      checkText(input.comment);
      const earlier = await this.database
        .prepare('SELECT 1 AS found FROM guest_reviews WHERE booking_id = ?')
        .get(bookingId);
      if (earlier !== undefined) {
        throw new Refusal(409, 'the guest of the stay has already been reviewed');
      }
      if (!(await this.bookings.tookPlace(row, now))) {
        throw new Refusal(409, 'only a stay that took place can be reviewed');
      }
      if (windowClosed(row.check_out, now)) {
        throw new Refusal(409, `a stay is reviewed up to ${REVIEW_WINDOW_DAYS} days after its check-out`);
      }
      await this.database
        .prepare(
          `INSERT INTO guest_reviews (id, booking_id, author_id, rating, comment, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(id, bookingId, callerId, input.rating, input.comment, clockIso());
    });
    return id;
  }

  /**
   * The review of the traveller of a booking, as `viewerId` reads it, or `null`: its author always reads it (the host or a manager
   * who wrote it), and anyone else who may see the booking once it is published. Anyone who may not see the booking gets a 404.
   */
  async ofBooking(bookingId: string, viewerId: string): Promise<GuestReview | null> {
    const row = await this.bookings.visible(bookingId, viewerId);
    const review = (await this.database
      .prepare(`SELECT * FROM guest_reviews g WHERE g.booking_id = ? AND ${REVIEW_NOT_UPHELD('g.id')}`)
      .get(bookingId)) as unknown as GuestReviewRow | undefined;
    if (review === undefined) {
      return null;
    }
    const published = await reviewsPublished(this.database, row, clockNow());
    return review.author_id === viewerId || published ? toGuestReview(review) : null;
  }

  /**
   * The published reviews of a traveller, written by the hosts of the stays it took: the most recently written first. Any signed-in
   * account reads them. An unknown account gets a 404. A review is published once the traveller's review of the same stay is written
   * too, or once the stay's window has closed (see `reviewsPublished`).
   */
  async ofAccount(accountId: string): Promise<GuestReview[]> {
    const account = await this.database.prepare('SELECT 1 AS found FROM accounts WHERE id = ?').get(accountId);
    if (account === undefined) {
      throw new Refusal(404, 'there is no such account');
    }
    const today = Math.floor(clockNow() / DAY_MS) * DAY_MS;
    const closedBefore = dateText(today - REVIEW_WINDOW_DAYS * DAY_MS);
    const rows = (await this.database
      .prepare(
        `SELECT g.* FROM guest_reviews g JOIN bookings b ON b.id = g.booking_id
          WHERE b.traveller_id = ?
            AND (b.check_out < ? OR EXISTS (SELECT 1 FROM reviews r WHERE r.booking_id = g.booking_id))
            AND ${REVIEW_NOT_UPHELD('g.id')}
          ORDER BY g.created_at DESC, g.seq DESC`,
      )
      .all(accountId, closedBefore)) as unknown as GuestReviewRow[];
    return rows.map(toGuestReview);
  }
}
