import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { TouristTax } from '@Contexts/Listings/Domain/Listing/TouristTax';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { DeclareTouristTaxCommandEvent } from './DeclareTouristTaxCommandEvent';

/**
 * Declares the city's tourist tax of a listing, when its host asks and it is not archived. The tax is a term of the
 * listing: a quote given before keeps the tax it was given with.
 */
export class DeclareTouristTaxCommandHandler extends CommandHandler<DeclareTouristTaxCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: DeclareTouristTaxCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const touristTax = TouristTax.create(payload.perGuestPerNight);
    if (touristTax.isFailure()) return touristTax;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const declared = listing.declareTouristTax(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      touristTax.data,
    );
    if (declared.isFailure()) return declared;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
