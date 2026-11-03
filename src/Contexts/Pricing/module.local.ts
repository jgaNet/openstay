import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { SetExtraGuestFeeCommandEvent } from '@Contexts/Pricing/Application/Commands/SetExtraGuestFee/SetExtraGuestFeeCommandEvent';
import { SetExtraGuestFeeCommandHandler } from '@Contexts/Pricing/Application/Commands/SetExtraGuestFee/SetExtraGuestFeeCommandHandler';
import { SetLastMinuteDiscountCommandEvent } from '@Contexts/Pricing/Application/Commands/SetLastMinuteDiscount/SetLastMinuteDiscountCommandEvent';
import { SetLastMinuteDiscountCommandHandler } from '@Contexts/Pricing/Application/Commands/SetLastMinuteDiscount/SetLastMinuteDiscountCommandHandler';
import { IExtraGuestFees } from '@Contexts/Pricing/Domain/Ports/IExtraGuestFees';
import { ILastMinuteDiscounts } from '@Contexts/Pricing/Domain/Ports/ILastMinuteDiscounts';
import { ListingsAsHosts } from '@Contexts/Pricing/Infrastructure/ListingsAsHosts';
import { PostgresListingPrices } from '@Contexts/Pricing/Infrastructure/PostgresListingPrices';

const prices = new PostgresListingPrices(PostgresDatabase.shared);

/** What Booking's quote and Listings' reading of a listing ask Pricing for: the fee per guest above the ones a price includes. */
export const extraGuestFees: IExtraGuestFees = prices;

/** What a quote and a listing ask Pricing for: the last-minute discount a listing gives, read when it is asked (feature 42). */
export const lastMinuteDiscounts: ILastMinuteDiscounts = prices;

/**
 * The Pricing context: the terms of a listing's price that Pricing decides. Who may price a listing is Listings' fact, asked through
 * a port Pricing owns (ListingHosts); the composition root gives the read port of Listings, because Listings reads Pricing's fees
 * too and the two wirings must not import each other.
 */
export function createPricingModule({
  actorsOfListings,
}: {
  actorsOfListings: ConstructorParameters<typeof ListingsAsHosts>[0];
}): Module {
  return new Module({
    name: 'Pricing',
    commands: [
      {
        event: SetExtraGuestFeeCommandEvent,
        handlers: [new SetExtraGuestFeeCommandHandler(prices, new ListingsAsHosts(actorsOfListings))],
      },
      {
        event: SetLastMinuteDiscountCommandEvent,
        handlers: [new SetLastMinuteDiscountCommandHandler(prices, new ListingsAsHosts(actorsOfListings))],
      },
    ],
  });
}
