import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ICollaborators } from '@Contexts/Pricing/Application/Ports/ICollaborators';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';
import { ListingNotPriceable } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFeeExceptions';
import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';
import { IListingPricesRepository } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPricesRepository';
import { SetLastMinuteDiscountCommandEvent } from '@Contexts/Pricing/Application/Commands/SetLastMinuteDiscount/SetLastMinuteDiscountCommandEvent';

/**
 * The host of a listing, or a manager of its organisation, sets the last-minute discount. Pricing asks Listings whose listing it
 * is, and Accounts whether the caller manages its organisation; the rule is decided here. A caller who is neither is refused, and
 * a listing that does not exist is not found. The discount itself is checked by the aggregate.
 */
export class SetLastMinuteDiscountCommandHandler extends CommandHandler<SetLastMinuteDiscountCommandEvent> {
  constructor(
    private readonly prices: IListingPricesRepository,
    private readonly listings: IListingHosts,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: SetLastMinuteDiscountCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Pricing');
    if (caller.isFailure()) return caller;

    const { id, withinDays, percent } = event.payload;
    const listing = await this.listings.hostOf(id);
    if (!listing) return Result.fail(new NotFoundException('Pricing', 'Listing not found', { id }));

    const allowed =
      listing.hostId === caller.data.value ||
      (listing.organisationId !== undefined &&
        (await this.collaborators.managesOrganisation(caller.data.value, listing.organisationId)));
    if (!allowed) return Result.fail(new ListingNotPriceable({ listingId: id }));

    const prices = (await this.prices.findByListing(id)) ?? ListingPrices.create({ listingId: id });
    const set = prices.setLastMinuteDiscount({ withinDays, percent });
    if (set.isFailure()) return set;

    const saved = await this.prices.save(prices);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(prices, context);
    return Result.ok();
  }
}
