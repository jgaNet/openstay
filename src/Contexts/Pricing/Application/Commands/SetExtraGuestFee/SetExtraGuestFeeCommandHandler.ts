import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { SetExtraGuestFeeCommandEvent } from '@Contexts/Pricing/Application/Commands/SetExtraGuestFee/SetExtraGuestFeeCommandEvent';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';
import { IListingPrices } from '@Contexts/Pricing/Application/Ports/IListingPrices';
import { ExtraGuestFee } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFee';
import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';
import { NotTheHost } from '@Contexts/Pricing/Domain/ListingPrices/PricingExceptions';

/**
 * A host sets the fee per guest above the ones a listing's price includes. Only the host, or a manager of the listing's
 * organisation, may; a listing the caller has no part in does not exist for them. A quote given before keeps what it showed.
 */
export class SetExtraGuestFeeCommandHandler extends CommandHandler<SetExtraGuestFeeCommandEvent> {
  constructor(
    private prices: IListingPrices,
    private hosts: IListingHosts,
  ) {
    super();
  }

  async execute({ payload }: SetExtraGuestFeeCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Pricing');
    if (caller.isFailure()) return caller;

    const role = await this.hosts.roleOn({ listingId: payload.listingId, accountId: caller.data.value });
    if (role === null) return Result.fail(new NotFoundException('Pricing', 'Listing not found'));
    if (role === 'viewer') return Result.fail(new NotTheHost());

    const fee = ExtraGuestFee.create({ fromGuests: payload.fromGuests, perGuestPerNight: payload.perGuestPerNight });
    if (fee.isFailure()) return fee;

    const prices =
      (await this.prices.load(payload.listingId)) ?? ListingPrices.create({ listingId: payload.listingId });
    const set = prices.setExtraGuestFee({ fee: fee.data });
    if (set.isFailure()) return set;

    const saved = await this.prices.save(prices);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(prices, context);

    return Result.ok();
  }
}
