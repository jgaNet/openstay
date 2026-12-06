import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { SetArrivalInstructionsCommandEvent } from './SetArrivalInstructionsCommandEvent';

/**
 * Writes the listing's arrival instructions, when its host or a manager of its organisation asks and it is not archived. Text of 1 to
 * 2,000 characters (InvalidArrivalInstructions otherwise). The traveller of a paid booking reads them from the day before the arrival,
 * and gets them by email that day (feature arrival-held-payout).
 */
export class SetArrivalInstructionsCommandHandler extends CommandHandler<SetArrivalInstructionsCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: SetArrivalInstructionsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const set = listing.setArrivalInstructions(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      payload.instructions,
    );
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
