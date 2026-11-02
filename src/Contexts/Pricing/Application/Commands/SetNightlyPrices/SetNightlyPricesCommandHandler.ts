import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ICollaborators } from '@Contexts/Pricing/Application/Ports/ICollaborators';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';
import { ListingNotPriceable } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFeeExceptions';
import { ListingArchivedNoPrices } from '@Contexts/Pricing/Domain/ListingPrices/NightlyPriceExceptions';
import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';
import { IListingPricesRepository } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPricesRepository';
import { SetNightlyPricesCommandEvent } from '@Contexts/Pricing/Application/Commands/SetNightlyPrices/SetNightlyPricesCommandEvent';

/**
 * The host of a listing, or a manager of its organisation, sets the price of many nights in one request, all or nothing.
 * The rule for who may price is the same as the extra-guest fee's; an archived listing takes no prices. The nights are
 * checked by the aggregate, and its version is saved once, in this command's one transaction: a concurrent request for
 * the same listing is re-decided on the version it wrote, never applied blindly.
 */
export class SetNightlyPricesCommandHandler extends CommandHandler<SetNightlyPricesCommandEvent> {
  constructor(
    private readonly prices: IListingPricesRepository,
    private readonly listings: IListingHosts,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: SetNightlyPricesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Pricing');
    if (caller.isFailure()) return caller;

    const { id, prices } = event.payload;
    const listing = await this.listings.hostOf(id);
    if (!listing) return Result.fail(new NotFoundException('Pricing', 'Listing not found', { id }));

    const allowed =
      listing.hostId === caller.data.value ||
      (listing.organisationId !== undefined &&
        (await this.collaborators.managesOrganisation(caller.data.value, listing.organisationId)));
    if (!allowed) return Result.fail(new ListingNotPriceable({ listingId: id }));
    if (listing.archived) return Result.fail(new ListingArchivedNoPrices({ listingId: id }));

    const current = (await this.prices.findByListing(id)) ?? ListingPrices.create({ listingId: id });
    const set = current.setNightlyPrices(prices);
    if (set.isFailure()) return set;

    const saved = await this.prices.save(current);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(current, context);
    return Result.ok();
  }
}
