import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import { clockIso } from '../clock';
import { Refusal } from '../errors';
import { inTransaction } from '../transactions';
import { Listings } from './listings';

/** The kind of a report of a listing: the listing, named by its id. */
export const LISTING_REPORT_KIND = 'listing';

/** The reasons a listing may be reported for. A reason outside them is refused. */
export const LISTING_REPORT_REASONS = ['inaccurate', 'scam', 'offensive', 'unsafe', 'other'] as const;
export type ListingReportReason = (typeof LISTING_REPORT_REASONS)[number];

/** The longest details a listing report may give, in characters. */
export const MAX_LISTING_REPORT_DETAILS = 1000;

/** A report of a listing as the account sends it: a reason from the list, and details when it wishes to give them. */
export interface ListingReportInput {
  reason: ListingReportReason;
  details?: string;
}

/**
 * The reports of listings, kept for the administrators to close (request 64). Any signed-in account that may see a listing reports
 * it: it is not the listing's host, nor a member of the organisation the listing belongs to. The report changes nothing about the
 * listing, which stays as it is for everyone until an administrator acts on it.
 */
export class ListingReports {
  constructor(
    private readonly database: Database,
    private readonly listings: Listings,
  ) {}

  /**
   * Reports a listing as `reporterId`, and answers the report's id. A listing the reporter cannot see (it does not exist, or is not
   * published and is not the reporter's to see) is a 404. The host of the listing, and each member of its organisation, reports
   * nothing of it (403). An account has one open report of a listing: a second while the first is open is a 409, and once the
   * administrators close the first, the account may report the listing again. The check and the write share one transaction, so of
   * two reports sent at the same moment by the same account, one is written and the other is refused.
   */
  async report(listingId: string, reporterId: string, input: ListingReportInput): Promise<string> {
    return inTransaction(this.database, async () => {
      await this.listings.get(listingId, reporterId);
      if ((await this.listings.standingOn(listingId, reporterId)) !== undefined) {
        throw new Refusal(403, 'the host and the members of the organisation of a listing do not report it');
      }
      const open = await this.database
        .prepare(
          'SELECT 1 AS found FROM reports WHERE kind = ? AND target_id = ? AND reporter_id = ? AND closed_at IS NULL',
        )
        .get(LISTING_REPORT_KIND, listingId, reporterId);
      if (open !== undefined) {
        throw new Refusal(409, 'a listing is reported once while its report is open');
      }
      const id = randomUUID();
      await this.database
        .prepare(
          'INSERT INTO reports (id, kind, target_id, reporter_id, reason, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .run(id, LISTING_REPORT_KIND, listingId, reporterId, input.reason, input.details ?? null, clockIso());
      return id;
    });
  }
}
