import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { SetDiscountsCommandEvent } from '@Contexts/Listings/Application/Commands/SetDiscounts/SetDiscountsCommandEvent';
import { IListings } from '@Contexts/Listings/Application/Ports/IListings';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { permissionOver } from '@Contexts/Listings/Application/Permissions/permissionOver';
import { Discounts } from '@Contexts/Listings/Domain/Listing/Discounts';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/**
 * A host sets the weekly and the monthly discount of a listing: the listing decides, and only its host may. A listing its
 * caller cannot see does not exist. A quote given before keeps the discount it was given with (ADR 20).
 */
export class SetDiscountsCommandHandler extends CommandHandler<SetDiscountsCommandEvent> {
  constructor(
    private listings: IListings,
    private collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: SetDiscountsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const listing = await this.listings.load(payload.listingId);
    const permission = listing ? await permissionOver(listing, caller.data.value, this.collaborators) : null;
    if (!listing || !isSeenBy(listing, caller.data.value, permission !== null)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    const discounts = Discounts.create({
      weeklyPercent: payload.weeklyPercent,
      monthlyPercent: payload.monthlyPercent,
    });
    if (discounts.isFailure()) return discounts;

    const set = listing.setDiscounts({
      actorId: caller.data.value,
      actsForHost: permission === 'manager',
      discounts: discounts.data,
    });
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(listing, context);

    return Result.ok();
  }
}
