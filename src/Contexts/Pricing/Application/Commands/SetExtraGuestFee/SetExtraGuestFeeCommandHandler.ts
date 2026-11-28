import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ExtraGuestFee } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFee';
import { IListingPricesRepository } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPricesRepository';
import { accessOf, pricesOf } from '@Contexts/Pricing/Application/ListingAccess';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';

import { SetExtraGuestFeeCommandEvent } from './SetExtraGuestFeeCommandEvent';

/**
 * Sets the extra guest fee of a listing, when its host (or a manager of its organisation) asks and it is not archived. The fee
 * is Pricing's: a stay priced from now on takes it, and a quote or a booking given before keeps what it showed.
 */
export class SetExtraGuestFeeCommandHandler extends CommandHandler<SetExtraGuestFeeCommandEvent> {
  constructor(
    private readonly prices: IListingPricesRepository,
    private readonly listings: IListingHosts,
  ) {
    super();
  }

  async execute({ payload }: SetExtraGuestFeeCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Pricing');
    if (by.isFailure()) return by;

    const fee = ExtraGuestFee.create({ fromGuests: payload.fromGuests, perGuestPerNight: payload.perGuestPerNight });
    if (fee.isFailure()) return fee;

    const facts = await this.listings.findListing(payload.listingId, by.data.value);
    if (!facts) return Result.fail(new NotFoundException('Pricing', 'Listing not found'));

    const prices = await pricesOf(this.prices, payload.listingId);
    const set = prices.setExtraGuestFee(accessOf(facts, by.data), fee.data);
    if (set.isFailure()) return set;

    const saved = await this.prices.save(prices);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(prices, context);
    return Result.ok();
  }
}
