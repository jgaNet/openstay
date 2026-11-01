import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { HouseRules } from '@Contexts/Listings/Domain/Listing/HouseRules';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';

import { DeclareHouseRulesCommandEvent } from './DeclareHouseRulesCommandEvent';

/** Declares the house rules of the host's listing, when the host asks and it is not archived. */
export class DeclareHouseRulesCommandHandler extends CommandHandler<DeclareHouseRulesCommandEvent> {
  constructor(private readonly listings: IListingRepository) {
    super();
  }

  async execute({ payload }: DeclareHouseRulesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const houseRules = HouseRules.create(payload);
    if (houseRules.isFailure()) return houseRules;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const declared = listing.declareHouseRules(by.data, houseRules.data);
    if (declared.isFailure()) return declared;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
