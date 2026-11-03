import { ExecutionContext, Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { CreatePromotionCodeCommandEvent } from '@Contexts/Pricing/Application/Commands/CreatePromotionCode/CreatePromotionCodeCommandEvent';
import { CreatePromotionCodeCommandHandler } from '@Contexts/Pricing/Application/Commands/CreatePromotionCode/CreatePromotionCodeCommandHandler';
import { SetExtraGuestFeeCommandEvent } from '@Contexts/Pricing/Application/Commands/SetExtraGuestFee/SetExtraGuestFeeCommandEvent';
import { SetExtraGuestFeeCommandHandler } from '@Contexts/Pricing/Application/Commands/SetExtraGuestFee/SetExtraGuestFeeCommandHandler';
import { SetLastMinuteDiscountCommandEvent } from '@Contexts/Pricing/Application/Commands/SetLastMinuteDiscount/SetLastMinuteDiscountCommandEvent';
import { SetLastMinuteDiscountCommandHandler } from '@Contexts/Pricing/Application/Commands/SetLastMinuteDiscount/SetLastMinuteDiscountCommandHandler';
import { SetNightlyPricesCommandEvent } from '@Contexts/Pricing/Application/Commands/SetNightlyPrices/SetNightlyPricesCommandEvent';
import { SetNightlyPricesCommandHandler } from '@Contexts/Pricing/Application/Commands/SetNightlyPrices/SetNightlyPricesCommandHandler';
import { GetPromotionCodesQueryHandler } from '@Contexts/Pricing/Application/Queries/GetPromotionCodes/GetPromotionCodesQueryHandler';
import { PromotionCodeUsage } from '@Contexts/Pricing/Application/Services/PromotionCodeUsage';
import { IPromotionCodeUses } from '@Contexts/Pricing/Domain/Ports/IPromotionCodeUses';
import { IExtraGuestFees } from '@Contexts/Pricing/Domain/Ports/IExtraGuestFees';
import { ILastMinuteDiscounts } from '@Contexts/Pricing/Domain/Ports/ILastMinuteDiscounts';
import { INightlyPrices } from '@Contexts/Pricing/Domain/Ports/INightlyPrices';
import { IPromotionCodeTerms } from '@Contexts/Pricing/Domain/Ports/IPromotionCodeTerms';
import { ListingsAsHosts } from '@Contexts/Pricing/Infrastructure/ListingsAsHosts';
import { PostgresListingPrices } from '@Contexts/Pricing/Infrastructure/PostgresListingPrices';
import { PostgresPromotionCodes } from '@Contexts/Pricing/Infrastructure/PostgresPromotionCodes';

const prices = new PostgresListingPrices(PostgresDatabase.shared);
const codes = new PostgresPromotionCodes(PostgresDatabase.shared);

/** What Booking's quote and Listings' reading of a listing ask Pricing for: the fee per guest above the ones a price includes. */
export const extraGuestFees: IExtraGuestFees = prices;

/** What a quote and a listing ask Pricing for: the last-minute discount a listing gives, read when it is asked (feature 42). */
export const lastMinuteDiscounts: ILastMinuteDiscounts = prices;

/** What a quote and a listing's nightly prices ask Pricing for: the nights its host priced one by one (feature 45). */
export const nightlyPrices: INightlyPrices = prices;

/** What a quote asks Pricing for: a promotion code of a listing, as its text, percentage and uses left (feature 43). */
export const promotionCodeTerms: IPromotionCodeTerms = codes;

/** What a booking made from a quote with a code asks Pricing for: one use of the code, in a transaction of its own (feature 43, ADR 47). */
export const promotionCodeUses: IPromotionCodeUses<ExecutionContext> = new PromotionCodeUsage(codes);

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
  const hosts = new ListingsAsHosts(actorsOfListings);
  return new Module({
    name: 'Pricing',
    commands: [
      {
        event: SetExtraGuestFeeCommandEvent,
        handlers: [new SetExtraGuestFeeCommandHandler(prices, hosts)],
      },
      {
        event: SetLastMinuteDiscountCommandEvent,
        handlers: [new SetLastMinuteDiscountCommandHandler(prices, hosts)],
      },
      {
        event: SetNightlyPricesCommandEvent,
        handlers: [new SetNightlyPricesCommandHandler(prices, hosts)],
      },
      {
        event: CreatePromotionCodeCommandEvent,
        handlers: [new CreatePromotionCodeCommandHandler(codes, hosts)],
      },
    ],
    queries: [new GetPromotionCodesQueryHandler(codes, hosts)],
  });
}
