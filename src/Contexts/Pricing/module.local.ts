import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ClearSeasonalPricesCommandEvent } from '@Contexts/Pricing/Application/Commands/ClearSeasonalPrices/ClearSeasonalPricesCommandEvent';
import { ClearSeasonalPricesCommandHandler } from '@Contexts/Pricing/Application/Commands/ClearSeasonalPrices/ClearSeasonalPricesCommandHandler';
import { SetDiscountsCommandEvent } from '@Contexts/Pricing/Application/Commands/SetDiscounts/SetDiscountsCommandEvent';
import { SetDiscountsCommandHandler } from '@Contexts/Pricing/Application/Commands/SetDiscounts/SetDiscountsCommandHandler';
import { SetExtraGuestFeeCommandEvent } from '@Contexts/Pricing/Application/Commands/SetExtraGuestFee/SetExtraGuestFeeCommandEvent';
import { SetExtraGuestFeeCommandHandler } from '@Contexts/Pricing/Application/Commands/SetExtraGuestFee/SetExtraGuestFeeCommandHandler';
import { SetLastMinuteDiscountCommandEvent } from '@Contexts/Pricing/Application/Commands/SetLastMinuteDiscount/SetLastMinuteDiscountCommandEvent';
import { SetLastMinuteDiscountCommandHandler } from '@Contexts/Pricing/Application/Commands/SetLastMinuteDiscount/SetLastMinuteDiscountCommandHandler';
import { SetNightlyPricesCommandEvent } from '@Contexts/Pricing/Application/Commands/SetNightlyPrices/SetNightlyPricesCommandEvent';
import { SetNightlyPricesCommandHandler } from '@Contexts/Pricing/Application/Commands/SetNightlyPrices/SetNightlyPricesCommandHandler';
import { SetSeasonalPriceCommandEvent } from '@Contexts/Pricing/Application/Commands/SetSeasonalPrice/SetSeasonalPriceCommandEvent';
import { SetSeasonalPriceCommandHandler } from '@Contexts/Pricing/Application/Commands/SetSeasonalPrice/SetSeasonalPriceCommandHandler';
import { SetSeasonalPriceInListingsCommandEvent } from '@Contexts/Pricing/Application/Commands/SetSeasonalPriceInListings/SetSeasonalPriceInListingsCommandEvent';
import { SetSeasonalPriceInListingsCommandHandler } from '@Contexts/Pricing/Application/Commands/SetSeasonalPriceInListings/SetSeasonalPriceInListingsCommandHandler';
import { GetNightlyPricesQueryHandler } from '@Contexts/Pricing/Application/Queries/GetNightlyPrices/GetNightlyPricesQueryHandler';
import { CreatePromotionCodeCommandEvent } from '@Contexts/Pricing/Application/Commands/CreatePromotionCode/CreatePromotionCodeCommandEvent';
import { CreatePromotionCodeCommandHandler } from '@Contexts/Pricing/Application/Commands/CreatePromotionCode/CreatePromotionCodeCommandHandler';
import { GetPromotionCodesQueryHandler } from '@Contexts/Pricing/Application/Queries/GetPromotionCodes/GetPromotionCodesQueryHandler';
import { PostgresPromotionCodes } from '@Contexts/Pricing/Infrastructure/PostgresPromotionCodes';
import { PostgresPromotionCodeQueries } from '@Contexts/Pricing/Infrastructure/PostgresPromotionCodeQueries';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';
import { PostgresListingPrices } from '@Contexts/Pricing/Infrastructure/PostgresListingPrices';
import { PostgresListingPriceQueries } from '@Contexts/Pricing/Infrastructure/PostgresListingPriceQueries';

/**
 * The Pricing context, wired to the database the application keeps its state in (ADR 45). `listings` answers whose listing it is,
 * its nightly price and what the caller may do with it: the composition root gives the adapter over Listings' and Accounts' read
 * models. Pricing's tables are declared here, after Listings' (the copy of its prices reads them), so this is wired after Listings.
 * A host's promotion codes are kept here too (ADR 47); a booking takes their uses through `PostgresPromotionCodeUses`, wired by the
 * composition root for Booking.
 */
export function pricingWiring(database: PostgresDatabase, listings: IListingHosts): Module {
  const prices = new PostgresListingPrices(database);
  const queries = new PostgresListingPriceQueries(database);
  const codes = new PostgresPromotionCodes(database);
  const codeQueries = new PostgresPromotionCodeQueries(database);

  return new Module({
    name: 'Pricing',
    commands: [
      {
        event: SetNightlyPricesCommandEvent,
        handlers: [new SetNightlyPricesCommandHandler(prices, listings)],
      },
      {
        event: SetSeasonalPriceCommandEvent,
        handlers: [new SetSeasonalPriceCommandHandler(prices, listings)],
      },
      {
        event: SetSeasonalPriceInListingsCommandEvent,
        handlers: [new SetSeasonalPriceInListingsCommandHandler(prices, listings)],
      },
      {
        event: ClearSeasonalPricesCommandEvent,
        handlers: [new ClearSeasonalPricesCommandHandler(prices, listings)],
      },
      { event: SetDiscountsCommandEvent, handlers: [new SetDiscountsCommandHandler(prices, listings)] },
      { event: SetExtraGuestFeeCommandEvent, handlers: [new SetExtraGuestFeeCommandHandler(prices, listings)] },
      {
        event: SetLastMinuteDiscountCommandEvent,
        handlers: [new SetLastMinuteDiscountCommandHandler(prices, listings)],
      },
      {
        event: CreatePromotionCodeCommandEvent,
        handlers: [new CreatePromotionCodeCommandHandler(codes, listings)],
      },
    ],
    queries: [
      new GetNightlyPricesQueryHandler(queries, listings),
      new GetPromotionCodesQueryHandler(codeQueries, listings),
    ],
  });
}
