import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { DeclareAmenitiesCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareAmenities/DeclareAmenitiesCommandEvent';
import { IListings } from '@Contexts/Listings/Application/Ports/IListings';
import { Amenities } from '@Contexts/Listings/Domain/Listing/Amenities';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/**
 * A host declares the amenities of a listing: the listing decides which are allowed and which are repeated, and only its
 * host may declare them. A listing its caller cannot see does not exist.
 */
export class DeclareAmenitiesCommandHandler extends CommandHandler<DeclareAmenitiesCommandEvent> {
  constructor(private listings: IListings) {
    super();
  }

  async execute({ payload }: DeclareAmenitiesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const listing = await this.listings.load(payload.listingId);
    if (!listing || !isSeenBy(listing, caller.data.value)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    const amenities = Amenities.create({ amenities: payload.amenities });
    if (amenities.isFailure()) return amenities;

    const declared = listing.declareAmenities({ actorId: caller.data.value, amenities: amenities.data });
    if (declared.isFailure()) return declared;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(listing, context);

    return Result.ok();
  }
}
