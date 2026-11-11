import { AggregateRoot, Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import { ReportMadeEvent } from '@Contexts/Moderation/Domain/Report/ReportEvents';

import { ModerationCaseSnapshot, ListingReportInput, ListingReportSnapshot } from './DTOs';
import { CannotReportThisListing, ListingAlreadyReported } from './ModerationCaseExceptions';
import { checkListingReportDetails, checkListingReportReason } from './ListingReportRules';

/**
 * The reports of one listing, kept for the administrators: one open report per account, so an account that reported a listing waits
 * for the administrators before it may report it again (ADR 65). Its id is born here, when the case is opened.
 */
export class ModerationCase extends AggregateRoot {
  #listingId: string;
  #reports: ListingReportSnapshot[];

  private constructor(id: Id, listingId: string, reports: ListingReportSnapshot[], version: number) {
    super(id, version);
    this.#listingId = listingId;
    this.#reports = reports;
  }

  /** Opens the case of a listing with no report yet. */
  static create(listingId: string): ModerationCase {
    return new ModerationCase(Id.generate(), listingId, [], 0);
  }

  /** Rebuilds a case from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: ModerationCaseSnapshot): ModerationCase {
    const { id, version, listingId, reports } = snapshot;
    if (reports.some(each => each.status !== 'OPEN')) throw new Error(`Corrupted moderation case ${id}`);
    return new ModerationCase(new Id(id), listingId, reports, version);
  }

  /**
   * Reports the listing for the account, which the listing's host and its organisation's members may not do, and which must see it.
   * A reason and details are checked here, then a second open report by the same account is refused. Returns the report's id, born here.
   */
  reportListing(input: ListingReportInput): IResult<string> {
    if (!input.reporter.canSee) return Result.fail(new NotFoundException('Moderation', 'Listing not found'));
    if (input.reporter.isHost || input.reporter.isMember) {
      return Result.fail(new CannotReportThisListing(this.#listingId));
    }

    const reason = checkListingReportReason(input.reason);
    if (reason.isFailure()) return Result.fail(reason.error);
    const details = checkListingReportDetails(input.details);
    if (details.isFailure()) return Result.fail(details.error);

    const again = this.#reports.some(each => each.reporterId === input.reporterId && each.status === 'OPEN');
    if (again) return Result.fail(new ListingAlreadyReported(this.#listingId));

    const id = Id.generate().value;
    this.#reports = [
      ...this.#reports,
      {
        id,
        reporterId: input.reporterId,
        reason: reason.data,
        details: details.data,
        reportedAt: input.at.toISOString(),
        status: 'OPEN',
      },
    ];
    this.record(ReportMadeEvent.set({ reportId: id, kind: 'listing', reporterId: input.reporterId }));
    return Result.ok(id);
  }

  toSnapshot(): ModerationCaseSnapshot {
    return { id: this._id.value, version: this.version, listingId: this.#listingId, reports: [...this.#reports] };
  }
}
