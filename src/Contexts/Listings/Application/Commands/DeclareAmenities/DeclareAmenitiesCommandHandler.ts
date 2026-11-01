import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Amenities } from '@Contexts/Listings/Domain/Listing/Amenities';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';

import { DeclareAmenitiesCommandEvent } from './DeclareAmenitiesCommandEvent';

/** Declares the amenities of the host's listing, when the host asks and it is not archived. */
export class DeclareAmenitiesCommandHandler extends CommandHandler<DeclareAmenitiesCommandEvent> {
  constructor(private readonly listings: IListingRepository) {
    super();
  }

  async execute({ payload }: DeclareAmenitiesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const amenities = Amenities.create(payload.amenities);
    if (amenities.isFailure()) return amenities;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const declared = listing.declareAmenities(by.data, amenities.data);
    if (declared.isFailure()) return declared;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
