import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { SetLastMinuteDiscountCommandEvent } from '@Contexts/Pricing/Application/Commands/SetLastMinuteDiscount/SetLastMinuteDiscountCommandEvent';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';
import { IListingPrices } from '@Contexts/Pricing/Application/Ports/IListingPrices';
import { LastMinuteDiscount } from '@Contexts/Pricing/Domain/ListingPrices/LastMinuteDiscount';
import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';
import { NotTheHost } from '@Contexts/Pricing/Domain/ListingPrices/PricingExceptions';

/**
 * A host sets the last-minute discount of a listing. Only the host, or a manager of the listing's organisation, may; a listing the
 * caller has no part in does not exist for them. A quote given before keeps what it showed.
 */
export class SetLastMinuteDiscountCommandHandler extends CommandHandler<SetLastMinuteDiscountCommandEvent> {
  constructor(
    private prices: IListingPrices,
    private hosts: IListingHosts,
  ) {
    super();
  }

  async execute({ payload }: SetLastMinuteDiscountCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Pricing');
    if (caller.isFailure()) return caller;

    const role = await this.hosts.roleOn({ listingId: payload.listingId, accountId: caller.data.value });
    if (role === null) return Result.fail(new NotFoundException('Pricing', 'Listing not found'));
    if (role === 'viewer') return Result.fail(new NotTheHost());

    const discount = LastMinuteDiscount.create({ withinDays: payload.withinDays, percent: payload.percent });
    if (discount.isFailure()) return discount;

    const prices =
      (await this.prices.load(payload.listingId)) ?? ListingPrices.create({ listingId: payload.listingId });
    const set = prices.setLastMinuteDiscount({ discount: discount.data });
    if (set.isFailure()) return set;

    const saved = await this.prices.save(prices);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(prices, context);

    return Result.ok();
  }
}
