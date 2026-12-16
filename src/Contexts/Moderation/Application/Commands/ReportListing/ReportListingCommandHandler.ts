import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ModerationCase } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCase';
import { IModerationCaseRepository } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IModerationCaseRepository';
import { IListingHosts } from '@Contexts/Moderation/Application/Ports/IListingHosts';

import { ReportListingCommandEvent } from './ReportListingCommandEvent';

/**
 * A signed-in account reports a listing it can see, once while the report is open (ADR 65). The case of the listing decides what may be
 * reported; the listing's facts are asked of Listings through a port. A listing that does not exist is a not-found. The result is the
 * report's id.
 */
export class ReportListingCommandHandler extends CommandHandler<ReportListingCommandEvent> {
  constructor(
    private readonly cases: IModerationCaseRepository,
    private readonly listings: IListingHosts,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ReportListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Moderation');
    if (by.isFailure()) return by;
    const reporterId = by.data.value;

    const listing = await this.listings.findListing(payload.listingId, reporterId);
    if (!listing) return Result.fail(new NotFoundException('Moderation', 'Listing not found'));

    const subject = { kind: 'listing' as const, subjectId: payload.listingId };
    const moderationCase = (await this.cases.findBySubject(subject)) ?? ModerationCase.open(subject);
    const reported = moderationCase.reportListing({
      reporterId,
      ownerId: listing.hostId,
      reason: payload.reason,
      details: payload.details,
      at: this.clock(),
      reporter: {
        canSee: listing.visibleToCaller,
        isHost: listing.hostId === reporterId,
        isMember: listing.memberOfItsOrganisation,
      },
    });
    if (reported.isFailure()) return reported;

    const saved = await this.cases.save(moderationCase);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(moderationCase, context);
    return Result.ok({ id: reported.data });
  }
}
