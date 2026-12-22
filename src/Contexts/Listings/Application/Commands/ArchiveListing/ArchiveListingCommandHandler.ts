import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { Clock } from '@SharedKernel/Application/Clock';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';
import { IApprovals } from '@Contexts/Listings/Application/Ports/IApprovals';
import { settleApproval } from '@SharedKernel/Application/Approvals';
import { digestOfListing } from '@Contexts/Listings/Domain/Listing/ListingDigest';

import { ArchiveListingCommandEvent } from './ArchiveListingCommandEvent';

/**
 * Archives a listing from any state: it changes no more after that. An archiving asked for with an approval (ADR 100) uses it
 * before its transaction, for this operation and the listing's terms as they are now, and gives it back when refused.
 */
export class ArchiveListingCommandHandler extends CommandHandler<ArchiveListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
    private readonly approvals: IApprovals,
    private readonly clock: Clock,
  ) {
    super();
  }

  override async handle(
    operation: IOperation<ArchiveListingCommandEvent>,
  ): Promise<IOperation<ArchiveListingCommandEvent>> {
    const { payload } = operation.event;
    const accountId = operation.context.auth.subjectId;
    if (payload.approvalId === undefined || !accountId) return super.handle(operation);

    const listing = await this.listings.findById(payload.listingId);
    const digest = listing ? digestOfListing(listing.toSnapshot()) : '';
    const used = await this.approvals.use(
      payload.approvalId,
      accountId,
      operation.context.auth.clientId ?? null,
      'ArchiveListing',
      { id: payload.listingId, arguments: {} },
      digest,
      this.clock(),
    );
    if (used.isFailure()) return operation.failed(used.error);

    const archived = await super.handle(operation);
    await settleApproval(this.approvals, payload.approvalId, accountId, archived, this.clock());
    return archived;
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: ArchiveListingCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute({ payload }: ArchiveListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const archived = listing.archive(await callerOf(listing.organisationId, by.data, this.collaborators));
    if (archived.isFailure()) return archived;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
