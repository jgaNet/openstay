import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ReinstatementNote } from '@Contexts/Listings/Domain/Listing/ReinstatementNote';
import { IAdministrators } from '@Contexts/Listings/Application/Ports/IAdministrators';

import { ReinstateListingCommandEvent } from './ReinstateListingCommandEvent';

/**
 * Publishes again a listing an upheld report suspended, when an administrator asks and says why. Only an administrator
 * reinstates: Accounts decides who is one, through the port (ADR 3); the aggregate refuses a listing moderation did not suspend.
 */
export class ReinstateListingCommandHandler extends CommandHandler<ReinstateListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly administrators: IAdministrators,
  ) {
    super();
  }

  protected async guard(_: ReinstateListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Listings', 'Only an administrator reinstates a listing'));
    }
    return Result.ok();
  }

  async execute({ payload }: ReinstateListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const note = ReinstatementNote.create(payload.note);
    if (note.isFailure()) return note;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const reinstated = listing.reinstate(note.data, by.data);
    if (reinstated.isFailure()) return reinstated;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok({ id: payload.listingId, status: listing.status });
  }
}
