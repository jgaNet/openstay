import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import { Bookings } from '../bookings/bookings';
import { clockIso, clockNow } from '../clock';
import { DAY_MS, dateText, daysFromToday, dayOf } from '../dates';
import { Refusal } from '../errors';
import { Listings } from '../listings/listings';
import { inTransaction } from '../transactions';

/** A traveller writes a review from the day after its stay's check-out, up to this many days after the check-out. */
export const REVIEW_WINDOW_DAYS = 14;

/** The three ratings of a review: each a whole number from 1 to 5. */
export interface ReviewRatings {
  cleanliness: number;
  accuracy: number;
  communication: number;
}

/** What a traveller sends as a review: its three ratings and a comment of 20 to 2,000 characters. */
export interface ReviewInput extends ReviewRatings {
  comment: string;
}

/** A review as the API answers it: written by `authorId` on the booking `bookingId`, at `createdAt`. */
export interface Review extends ReviewRatings {
  id: string;
  bookingId: string;
  authorId: string;
  comment: string;
  createdAt: string;
}

interface ReviewRow {
  id: string;
  booking_id: string;
  author_id: string;
  cleanliness: number;
  accuracy: number;
  communication: number;
  comment: string;
  created_at: string;
}

/** The whole days from a stay's check-out to today: 1 on the day after check-out, 0 on check-out day, negative before. */
function daysAfterCheckOut(checkOut: string, now: number): number {
  return -daysFromToday(dayOf(checkOut) ?? NaN, now);
}

function toReview(row: ReviewRow): Review {
  return {
    id: row.id,
    bookingId: row.booking_id,
    authorId: row.author_id,
    cleanliness: row.cleanliness,
    accuracy: row.accuracy,
    communication: row.communication,
    comment: row.comment,
    createdAt: row.created_at,
  };
}

/**
 * The reviews travellers write of their stays. A stay that took place (its booking confirmed, its check-out before today) is
 * reviewed once, by its traveller, from the day after its check-out up to `REVIEW_WINDOW_DAYS` after it. The review never
 * changes. It is published from the day its window closes: nothing is stored for that, the reads derive it from the check-out
 * date and the time asked, so a review is read by everyone who sees its listing once it is published, and by its author always.
 */
export class Reviews {
  constructor(
    private readonly database: Database,
    private readonly bookings: Bookings,
    private readonly listings: Listings,
  ) {}

  /**
   * Writes the review of a stay by its traveller, and answers its id. Anyone who may see the booking but is not its traveller is
   * refused (403); anyone else gets a 404. A stay that already has a review is refused (409), and so is one that did not take place
   * (see `Bookings.tookPlace`), or whose window is past. The check and the write share one transaction, so of two reviews sent at
   * the same moment, one is written and the other is refused.
   */
  async write(bookingId: string, travellerId: string, input: ReviewInput): Promise<string> {
    const id = randomUUID();
    await inTransaction(this.database, async () => {
      const now = clockNow();
      const row = await this.bookings.visible(bookingId, travellerId);
      if (row.traveller_id !== travellerId) {
        throw new Refusal(403, 'only the traveller of a booking reviews its stay');
      }
      const earlier = await this.database.prepare('SELECT 1 AS found FROM reviews WHERE booking_id = ?').get(bookingId);
      if (earlier !== undefined) {
        throw new Refusal(409, 'the stay has already been reviewed');
      }
      if (!(await this.bookings.tookPlace(row, now))) {
        throw new Refusal(409, 'only a stay that took place can be reviewed');
      }
      if (daysAfterCheckOut(row.check_out, now) > REVIEW_WINDOW_DAYS) {
        throw new Refusal(409, `a stay is reviewed up to ${REVIEW_WINDOW_DAYS} days after its check-out`);
      }
      await this.database
        .prepare(
          `INSERT INTO reviews (id, booking_id, author_id, cleanliness, accuracy, communication, comment, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          bookingId,
          travellerId,
          input.cleanliness,
          input.accuracy,
          input.communication,
          input.comment,
          clockIso(),
        );
    });
    return id;
  }

  /**
   * The review of a booking as `viewerId` reads it, or `null`: the traveller's review is read by its author, and by anyone who may
   * see the booking once it is published. Anyone who may not see the booking gets a 404.
   */
  async ofBooking(bookingId: string, viewerId: string): Promise<Review | null> {
    const row = await this.bookings.visible(bookingId, viewerId);
    const review = (await this.database
      .prepare('SELECT * FROM reviews WHERE booking_id = ?')
      .get(bookingId)) as unknown as ReviewRow | undefined;
    if (review === undefined) {
      return null;
    }
    const published = daysAfterCheckOut(row.check_out, clockNow()) > REVIEW_WINDOW_DAYS;
    return review.author_id === viewerId || published ? toReview(review) : null;
  }

  /**
   * The published reviews of a listing, the most recently written first. The listing must be visible to `viewerId` (see
   * `Listings.get`). A review is published once its stay's window has closed: its check-out is more than `REVIEW_WINDOW_DAYS`
   * days before today.
   */
  async ofListing(listingId: string, viewerId?: string): Promise<Review[]> {
    await this.listings.get(listingId, viewerId);
    const today = Math.floor(clockNow() / DAY_MS) * DAY_MS;
    const closedBefore = dateText(today - REVIEW_WINDOW_DAYS * DAY_MS);
    const rows = (await this.database
      .prepare(
        `SELECT r.* FROM reviews r JOIN bookings b ON b.id = r.booking_id
          WHERE b.listing_id = ? AND b.check_out < ?
          ORDER BY r.created_at DESC, r.seq DESC`,
      )
      .all(listingId, closedBefore)) as unknown as ReviewRow[];
    return rows.map(toReview);
  }
}
