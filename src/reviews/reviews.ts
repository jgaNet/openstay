import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import { Bookings } from '../bookings/bookings';
import { clockIso, clockNow } from '../clock';
import { DAY_MS, dateText, daysFromToday, dayOf } from '../dates';
import { Refusal } from '../errors';
import { Listings } from '../listings/listings';
import { REVIEW_NOT_UPHELD } from '../moderation/moderation';
import { inTransaction } from '../transactions';
import { checkText } from './rules';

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

/** The reply of a host to a review: its text, and when it was written. */
export interface ReviewReply {
  text: string;
  createdAt: string;
}

/**
 * A review as the API answers it: written by `authorId` on the booking `bookingId`, at `createdAt`, with the host's `reply` to it
 * (`null` until one is written).
 */
export interface Review extends ReviewRatings {
  id: string;
  bookingId: string;
  authorId: string;
  comment: string;
  createdAt: string;
  reply: ReviewReply | null;
}

/** A review row, with the reply joined to it: both reply columns are `null` when there is none. */
interface ReviewRow {
  id: string;
  booking_id: string;
  author_id: string;
  cleanliness: number;
  accuracy: number;
  communication: number;
  comment: string;
  created_at: string;
  reply_text: string | null;
  reply_created_at: string | null;
}

/** The columns of a review and its reply, read together: a review without one has a `null` reply. */
const REVIEW_WITH_REPLY = `SELECT r.*, p.text AS reply_text, p.created_at AS reply_created_at
  FROM reviews r LEFT JOIN review_replies p ON p.review_id = r.id`;

/** The whole days from a stay's check-out to today: 1 on the day after check-out, 0 on check-out day, negative before. */
function daysAfterCheckOut(checkOut: string, now: number): number {
  return -daysFromToday(dayOf(checkOut) ?? NaN, now);
}

/** Whether the review window of a stay with this check-out date has closed at `now`: its check-out is more than `REVIEW_WINDOW_DAYS` days before today. */
export function windowClosed(checkOut: string, now: number): boolean {
  return daysAfterCheckOut(checkOut, now) > REVIEW_WINDOW_DAYS;
}

/**
 * The check-out date before which a stay's review window has closed at `now`: a stay checked out on this date or later is still
 * open, one checked out before it is closed. A review is published once its stay's check-out is before this date.
 */
export function closedBefore(now: number): string {
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  return dateText(today - REVIEW_WINDOW_DAYS * DAY_MS);
}

/**
 * Whether the two reviews of a stay (the traveller's and the host's) are published at `now`: together, once both are written, or
 * once the window has closed when one is missing, whichever comes first. Read from what is stored, so nothing is stored for it.
 */
export async function reviewsPublished(database: Database, booking: { id: string; check_out: string }, now: number) {
  if (windowClosed(booking.check_out, now)) {
    return true;
  }
  const both = await database
    .prepare(
      `SELECT 1 AS found FROM reviews r JOIN guest_reviews g ON g.booking_id = r.booking_id WHERE r.booking_id = ?`,
    )
    .get(booking.id);
  return both !== undefined;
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
    reply:
      row.reply_text === null || row.reply_created_at === null
        ? null
        : { text: row.reply_text, createdAt: row.reply_created_at },
  };
}

/**
 * The reviews travellers write of their stays. A stay that took place (its booking confirmed, its check-out before today) is
 * reviewed once, by its traveller, from the day after its check-out up to `REVIEW_WINDOW_DAYS` after it. The review never
 * changes. It is published together with the host's review of the same stay, once both are written, or when its window closes
 * with one missing, whichever comes first: nothing is stored for that, the reads derive it (see `reviewsPublished`), so a review
 * is read by everyone who sees its listing once it is published, and by its author always.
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
   * (see `Bookings.tookPlace`), or whose window is past. A comment that breaks a review rule is refused (422, naming the rule) after
   * the traveller's check and before the state checks, and nothing is written. The check and the write share one transaction, so of
   * two reviews sent at the same moment, one is written and the other is refused.
   */
  async write(bookingId: string, travellerId: string, input: ReviewInput): Promise<string> {
    const id = randomUUID();
    await inTransaction(this.database, async () => {
      const now = clockNow();
      const row = await this.bookings.visible(bookingId, travellerId);
      if (row.traveller_id !== travellerId) {
        throw new Refusal(403, 'only the traveller of a booking reviews its stay');
      }
      checkText(input.comment);
      const earlier = await this.database.prepare('SELECT 1 AS found FROM reviews WHERE booking_id = ?').get(bookingId);
      if (earlier !== undefined) {
        throw new Refusal(409, 'the stay has already been reviewed');
      }
      if (!(await this.bookings.tookPlace(row, now))) {
        throw new Refusal(409, 'only a stay that took place can be reviewed');
      }
      if (windowClosed(row.check_out, now)) {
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
      .prepare(`${REVIEW_WITH_REPLY} WHERE r.booking_id = ? AND ${REVIEW_NOT_UPHELD('r.id')}`)
      .get(bookingId)) as unknown as ReviewRow | undefined;
    if (review === undefined) {
      return null;
    }
    const published = await reviewsPublished(this.database, row, clockNow());
    return review.author_id === viewerId || published ? toReview(review) : null;
  }

  /**
   * The published reviews of a listing, the most recently written first. The listing must be visible to `viewerId` (see
   * `Listings.get`). A review is published once the host has written its stay's review too, or once the stay's window has
   * closed: its check-out is more than `REVIEW_WINDOW_DAYS` days before today.
   */
  async ofListing(listingId: string, viewerId?: string): Promise<Review[]> {
    await this.listings.get(listingId, viewerId);
    const rows = (await this.database
      .prepare(
        `${REVIEW_WITH_REPLY} JOIN bookings b ON b.id = r.booking_id
          WHERE b.listing_id = ?
            AND (b.check_out < ? OR EXISTS (SELECT 1 FROM guest_reviews g WHERE g.booking_id = r.booking_id))
            AND ${REVIEW_NOT_UPHELD('r.id')}
          ORDER BY r.created_at DESC, r.seq DESC`,
      )
      .all(listingId, closedBefore(clockNow()))) as unknown as ReviewRow[];
    return rows.map(toReview);
  }
}
