import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ReinstatementNote } from '@Contexts/Listings/Domain/Listing/ReinstatementNote';
import { IAdministrators } from '@Contexts/Listings/Application/Ports/IAdministrators';

import { IApprovals } from '@Contexts/Listings/Application/Ports/IApprovals';
import { runOnApproval } from '@SharedKernel/Application/Approvals';
import { digestOfReinstatement } from '@Contexts/Listings/Domain/Listing/ModeratedListingDigest';

import { ReinstateListingCommandEvent } from './ReinstateListingCommandEvent';

/**
 * Publishes again a listing an upheld report suspended, when an administrator asks and says why. Only an administrator
 * reinstates: Accounts decides who is one, through the port (ADR 3); the aggregate refuses a listing moderation did not suspend.
 */
export class ReinstateListingCommandHandler extends CommandHandler<ReinstateListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly administrators: IAdministrators,
    private readonly approvals: IApprovals,
    private readonly clock: Clock,
  ) {
    super();
  }

  /** A decision asked with an approval (ADR 117) uses it first, for the reinstatement as it is now, and gives it back when refused. */
  override async handle(
    operation: IOperation<ReinstateListingCommandEvent>,
  ): Promise<IOperation<ReinstateListingCommandEvent>> {
    return runOnApproval(
      operation,
      this.approvals,
      'ReinstateListing',
      { id: operation.event.payload.listingId, arguments: { note: operation.event.payload.note } },
      async () => {
        const listing = await this.listings.findById(operation.event.payload.listingId);
        return listing ? digestOfReinstatement({ id: operation.event.payload.listingId, status: listing.status }) : '';
      },
      this.clock(),
      each => super.handle(each),
    );
  }

  protected async guard(_: ReinstateListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Listings', 'Only an administrator reinstates a listing'));
    }
    return Result.ok();
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: ReinstateListingCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute({ payload }: ReinstateListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const note = ReinstatementNote.create(payload.note);
    if (note.isFailure()) return note;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const reinstated = listing.reinstate(note.data, by.data, this.clock());
    if (reinstated.isFailure()) return reinstated;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok({ id: payload.listingId, status: listing.status });
  }
}
