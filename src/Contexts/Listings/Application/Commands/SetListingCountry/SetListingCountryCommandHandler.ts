import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Country } from '@Contexts/Listings/Domain/Listing/Country';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { SetListingCountryCommandEvent } from './SetListingCountryCommandEvent';

/**
 * Places the listing in a country, when its host or a manager of its organisation asks and it is not archived. A different
 * country undoes its verification; the same country keeps it. A code that is not one of the listed countries is refused.
 */
export class SetListingCountryCommandHandler extends CommandHandler<SetListingCountryCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: SetListingCountryCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const country = Country.create(payload.country);
    if (country.isFailure()) return country;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const set = listing.changeCountry(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      country.data,
    );
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
