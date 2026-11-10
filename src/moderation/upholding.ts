import type { Database } from '../database';
import { Listings } from '../listings/listings';
import { LISTING_REPORT_KIND } from '../listings/listing-reports';
import { inTransaction } from '../transactions';
import { ModerationQueue, ReadReport } from './moderation';

/**
 * Upholding a report (request 65): an administrator closes the report as upheld, and the report's subject changes. The queue closes
 * every open report on the subject with the decision, so the change of the subject happens once, however many reports it closes.
 *
 * A listing is suspended by moderation. A review or a message needs nothing written here: once its report is upheld it is read as
 * removed (see `REVIEW_NOT_UPHELD` and `MESSAGE_NOT_UPHELD`). Closing and the change share one transaction, so of two administrators
 * upholding reports of one listing at the same moment, one closes them and suspends it, and the other is refused by the queue (409).
 */
export class Upholding {
  constructor(
    private readonly database: Database,
    private readonly queue: ModerationQueue,
    private readonly listings: Listings,
  ) {}

  /** Upholds the report of the id with `note`, and answers the report as it now reads. See `ModerationQueue.close` for the refusals. */
  async uphold(reportId: string, administratorId: string, note: string): Promise<ReadReport> {
    return inTransaction(this.database, async () => {
      const report = await this.queue.close(reportId, administratorId, 'upheld', note);
      if (report.kind === LISTING_REPORT_KIND) {
        await this.listings.suspendForModeration(report.subjectId, administratorId, note);
      }
      return report;
    });
  }
}
