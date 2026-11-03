import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { SetNightlyPricesCommandEvent } from '@Contexts/Pricing/Application/Commands/SetNightlyPrices/SetNightlyPricesCommandEvent';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';
import { IListingPrices } from '@Contexts/Pricing/Application/Ports/IListingPrices';
import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';
import { NightlyPrices } from '@Contexts/Pricing/Domain/ListingPrices/NightlyPrices';
import { NotTheHost } from '@Contexts/Pricing/Domain/ListingPrices/PricingExceptions';

/**
 * A host prices many nights of a listing at once, each a season of one night (feature 45). Only the host, or a manager of the
 * listing's organisation, may; a listing the caller has no part in does not exist for them. All the nights are one change to one
 * aggregate in one transaction: either every night takes its price, or none does. Quotes and bookings given before keep theirs.
 */
export class SetNightlyPricesCommandHandler extends CommandHandler<SetNightlyPricesCommandEvent> {
  constructor(
    private prices: IListingPrices,
    private hosts: IListingHosts,
  ) {
    super();
  }

  async execute(
    { payload }: SetNightlyPricesCommandEvent,
    context: ExecutionContext,
    today: string = new Date().toISOString().slice(0, 10),
  ): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Pricing');
    if (caller.isFailure()) return caller;

    const role = await this.hosts.roleOn({ listingId: payload.listingId, accountId: caller.data.value });
    if (role === null) return Result.fail(new NotFoundException('Pricing', 'Listing not found'));
    if (role === 'viewer') return Result.fail(new NotTheHost());

    const nights = NightlyPrices.create(payload.prices, today);
    if (nights.isFailure()) return nights;

    const prices =
      (await this.prices.load(payload.listingId)) ?? ListingPrices.create({ listingId: payload.listingId });
    const set = prices.setNightlyPrices({ prices: nights.data });
    if (set.isFailure()) return set;

    const saved = await this.prices.save(prices);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(prices, context);

    return Result.ok();
  }
}
