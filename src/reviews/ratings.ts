import type { Database } from '../database';
import { clockNow } from '../clock';
import { Refusal } from '../errors';
import { REVIEW_NOT_UPHELD } from '../moderation/moderation';
import { closedBefore } from './reviews';

/** A review is published when its stay's check-out is before the date `closedBefore` gives, or the host's review of the same stay is written. */
const PUBLISHED = `(b.check_out < ? OR EXISTS (SELECT 1 FROM guest_reviews g WHERE g.booking_id = r.booking_id))`;

/**
 * The rating of a listing, from its published reviews: the average of each criterion, rounded half up to one decimal; the
 * overall, the average of those three rounded averages, rounded half up to one decimal; and how many reviews there are.
 */
export interface Rating {
  cleanliness: number;
  accuracy: number;
  communication: number;
  overall: number;
  count: number;
}

/** The rating of a host, from the published reviews of all its listings together: `overall` is `null` and `count` is 0 with none. */
export interface HostRating {
  overall: number | null;
  count: number;
}

/**
 * The listings in the rating order: the highest `overall` first, the listings with no rating last. The sort is stable, so the
 * listings that tie (the same overall, or both unrated) keep the order they came in, which is the order a search gives without a sort.
 */
export function inRatingOrder<T extends { rating: Rating | null }>(listings: T[]): T[] {
  return [...listings].sort((a, b) => {
    if (a.rating === null || b.rating === null) {
      return (a.rating === null ? 1 : 0) - (b.rating === null ? 1 : 0);
    }
    return b.rating.overall - a.rating.overall;
  });
}

/** The number of published reviews, and the total of each criterion over them. */
interface Totals {
  count: number;
  cleanliness: number;
  accuracy: number;
  communication: number;
}

interface TotalsRow {
  group_id?: string;
  count: number | null;
  cleanliness: number | null;
  accuracy: number | null;
  communication: number | null;
}

/**
 * The average of whole ratings, rounded half up to one decimal, as a whole number of tenths: 17 over 4 is 4.25, which is 43
 * tenths. Integer arithmetic only, so no float rounding can move a half.
 */
function tenthsOf(sum: number, count: number): number {
  return Math.floor((20 * sum + count) / (2 * count));
}

/**
 * The rating the totals give, or `null` when there is no review. Each criterion is rounded before the overall averages them: the
 * overall is the mean of three tenths values, so it is rounded half up from `(2 * sum + 3) / 6` tenths.
 */
export function ratingOf(totals: Totals): Rating | null {
  if (totals.count === 0) {
    return null;
  }
  const cleanliness = tenthsOf(totals.cleanliness, totals.count);
  const accuracy = tenthsOf(totals.accuracy, totals.count);
  const communication = tenthsOf(totals.communication, totals.count);
  const overall = Math.floor((2 * (cleanliness + accuracy + communication) + 3) / 6);
  return {
    cleanliness: cleanliness / 10,
    accuracy: accuracy / 10,
    communication: communication / 10,
    overall: overall / 10,
    count: totals.count,
  };
}

/** The totals of a row of the aggregate queries: a group with no review gives nulls, which count as none. */
function totalsOf(row: TotalsRow): Totals {
  return {
    count: row.count ?? 0,
    cleanliness: row.cleanliness ?? 0,
    accuracy: row.accuracy ?? 0,
    communication: row.communication ?? 0,
  };
}

/**
 * The ratings of listings and hosts. Both are derived on every read from the traveller's reviews that are published at that time
 * (see `publishedBefore`): a review counts once it is published, and a host's review of a guest counts for nothing here. Nothing is
 * stored for a rating.
 */
export class Ratings {
  constructor(private readonly database: Database) {}

  /** The rating of a listing, or `null` when none of its reviews is published. */
  async ofListing(listingId: string): Promise<Rating | null> {
    return (await this.ofListings([listingId])).get(listingId) ?? null;
  }

  /**
   * The ratings of the listings named, by listing id. A listing with no published review has no entry, so it reads as `null`.
   * The listings need not be visible to anyone: the caller decides what is shown.
   */
  async ofListings(listingIds: string[]): Promise<Map<string, Rating>> {
    const ratings = new Map<string, Rating>();
    if (listingIds.length === 0) {
      return ratings;
    }
    const rows = await this.database
      .prepare(
        `SELECT b.listing_id AS group_id, COUNT(*) AS count, SUM(r.cleanliness) AS cleanliness,
                SUM(r.accuracy) AS accuracy, SUM(r.communication) AS communication
           FROM reviews r JOIN bookings b ON b.id = r.booking_id
          WHERE b.listing_id = ANY(?) AND ${PUBLISHED} AND ${REVIEW_NOT_UPHELD('r.id')}
          GROUP BY b.listing_id`,
      )
      .all<TotalsRow>(listingIds, closedBefore(clockNow()));
    for (const row of rows) {
      const rating = ratingOf(totalsOf(row));
      if (rating !== null && row.group_id !== undefined) {
        ratings.set(row.group_id, rating);
      }
    }
    return ratings;
  }

  /**
   * The rating of a host: its published reviews across every listing it hosts, whatever their state, computed as a listing's rating is.
   * A host with none has `overall: null` and `count: 0`. Any account is read; an id no account has is refused (404).
   */
  async ofHost(hostId: string): Promise<HostRating> {
    const account = await this.database.prepare('SELECT 1 AS found FROM accounts WHERE id = ?').get(hostId);
    if (account === undefined) {
      throw new Refusal(404, 'there is no such account');
    }
    const row = await this.database
      .prepare(
        `SELECT COUNT(*) AS count, SUM(r.cleanliness) AS cleanliness,
                SUM(r.accuracy) AS accuracy, SUM(r.communication) AS communication
           FROM reviews r
           JOIN bookings b ON b.id = r.booking_id
           JOIN listings l ON l.id = b.listing_id
          WHERE l.host_id = ? AND ${PUBLISHED} AND ${REVIEW_NOT_UPHELD('r.id')}`,
      )
      .get<TotalsRow>(hostId, closedBefore(clockNow()));
    const rating = row === undefined ? null : ratingOf(totalsOf(row));
    return { overall: rating?.overall ?? null, count: rating?.count ?? 0 };
  }
}
