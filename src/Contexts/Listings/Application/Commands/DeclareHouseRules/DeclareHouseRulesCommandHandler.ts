import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { HouseRules } from '@Contexts/Listings/Domain/Listing/HouseRules';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { DeclareHouseRulesCommandEvent } from './DeclareHouseRulesCommandEvent';

/** Declares the house rules of the host's listing, when the host asks and it is not archived. */
export class DeclareHouseRulesCommandHandler extends CommandHandler<DeclareHouseRulesCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: DeclareHouseRulesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const houseRules = HouseRules.create(payload);
    if (houseRules.isFailure()) return houseRules;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const declared = listing.declareHouseRules(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      houseRules.data,
    );
    if (declared.isFailure()) return declared;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
