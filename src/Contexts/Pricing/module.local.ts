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
import { Clock } from '@SharedKernel/Application/Clock';
import { IAdministrators } from '@Contexts/Pricing/Application/Ports/IAdministrators';
import { SetRatesCommandEvent } from '@Contexts/Pricing/Application/Commands/SetRates/SetRatesCommandEvent';
import { SetRatesCommandHandler } from '@Contexts/Pricing/Application/Commands/SetRates/SetRatesCommandHandler';
import { GetRatesQueryHandler } from '@Contexts/Pricing/Application/Queries/GetRates/GetRatesQueryHandler';
import { RatesSetHandler } from '@Contexts/Pricing/Application/Events/RatesSetHandler';
import { RatesSetEvent } from '@Contexts/Pricing/Domain/ExchangeRates/ExchangeRatesEvents';
import { PostgresExchangeRates } from '@Contexts/Pricing/Infrastructure/PostgresExchangeRates';
import { PostgresExchangeRateQueries } from '@Contexts/Pricing/Infrastructure/PostgresExchangeRateQueries';
import { RoomTypePriceSetIntegrationEventHandler } from '@Contexts/Pricing/Application/Events/RoomTypePriceSetIntegrationEventHandler';
import { RoomTypePriceSetIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';
import { RoomTypeRatesSetIntegrationEventHandler } from '@Contexts/Pricing/Application/Events/RoomTypeRatesSetIntegrationEventHandler';
import { RoomTypeRatesSetIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/RoomTypeIntegrationEvents';

/**
 * The Pricing context, wired to the database the application keeps its state in (ADR 45). `listings` answers whose listing it is,
 * its nightly price and what the caller may do with it: the composition root gives the adapter over Listings' and Accounts' read
 * models. Pricing's tables are declared here, after Listings' (the copy of its prices reads them), so this is wired after Listings.
 * A host's promotion codes are kept here too (ADR 47); a booking takes their uses through `PostgresPromotionCodeUses`, wired by the
 * composition root for Booking. The exchange rates (feature 88, ADR 87) are set by an administrator, whom `administrators` answers from
 * Accounts, and `clock` says when they are set; setting them records RatesSet, and its policy says the decision to the audit log. A room type's price set in Hotels prices each of its units here,
 * through an anti-corruption handler, as a host would (the hotels storm), on Port Ouvert's day `clock` gives.
 */
export function pricingWiring(
  database: PostgresDatabase,
  listings: IListingHosts,
  administrators: IAdministrators,
  clock: Clock,
): Module {
  const prices = new PostgresListingPrices(database);
  const queries = new PostgresListingPriceQueries(database);
  const codes = new PostgresPromotionCodes(database);
  const codeQueries = new PostgresPromotionCodeQueries(database);

  return new Module({
    name: 'Pricing',
    commands: [
      {
        event: SetNightlyPricesCommandEvent,
        handlers: [new SetNightlyPricesCommandHandler(prices, listings, clock)],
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
      {
        event: SetRatesCommandEvent,
        handlers: [new SetRatesCommandHandler(new PostgresExchangeRates(database), administrators, clock)],
      },
    ],
    queries: [
      new GetNightlyPricesQueryHandler(queries, listings),
      new GetPromotionCodesQueryHandler(codeQueries, listings),
      new GetRatesQueryHandler(new PostgresExchangeRateQueries(database)),
    ],
    domainEvents: [{ event: RatesSetEvent, handlers: [new RatesSetHandler()] }],
    integrationEvents: [
      {
        event: RoomTypePriceSetIntegrationEvent,
        handlers: [new RoomTypePriceSetIntegrationEventHandler(prices, listings, clock)],
      },
      {
        event: RoomTypeRatesSetIntegrationEvent,
        handlers: [new RoomTypeRatesSetIntegrationEventHandler(prices, listings, clock)],
      },
    ],
  });
}
