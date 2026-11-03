import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ArchiveListingCommandEvent } from '@Contexts/Listings/Application/Commands/ArchiveListing/ArchiveListingCommandEvent';
import { ArchiveListingCommandHandler } from '@Contexts/Listings/Application/Commands/ArchiveListing/ArchiveListingCommandHandler';
import { DescribeListingCommandEvent } from '@Contexts/Listings/Application/Commands/DescribeListing/DescribeListingCommandEvent';
import { DescribeListingCommandHandler } from '@Contexts/Listings/Application/Commands/DescribeListing/DescribeListingCommandHandler';
import { DeclareAmenitiesCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareAmenities/DeclareAmenitiesCommandEvent';
import { DeclareAmenitiesCommandHandler } from '@Contexts/Listings/Application/Commands/DeclareAmenities/DeclareAmenitiesCommandHandler';
import { FavouriteListingCommandEvent } from '@Contexts/Listings/Application/Commands/FavouriteListing/FavouriteListingCommandEvent';
import { FavouriteListingCommandHandler } from '@Contexts/Listings/Application/Commands/FavouriteListing/FavouriteListingCommandHandler';
import { UnfavouriteListingCommandEvent } from '@Contexts/Listings/Application/Commands/UnfavouriteListing/UnfavouriteListingCommandEvent';
import { UnfavouriteListingCommandHandler } from '@Contexts/Listings/Application/Commands/UnfavouriteListing/UnfavouriteListingCommandHandler';
import { GetMyFavouritesQueryHandler } from '@Contexts/Listings/Application/Queries/GetMyFavourites/GetMyFavouritesQueryHandler';
import { PostgresFavouriteQueries } from '@Contexts/Listings/Infrastructure/PostgresFavouriteQueries';
import { PostgresFavourites } from '@Contexts/Listings/Infrastructure/PostgresFavourites';
import { DeclareHouseRulesCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareHouseRules/DeclareHouseRulesCommandEvent';
import { DeclareHouseRulesCommandHandler } from '@Contexts/Listings/Application/Commands/DeclareHouseRules/DeclareHouseRulesCommandHandler';
import { DeclareTouristTaxCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareTouristTax/DeclareTouristTaxCommandEvent';
import { DeclareTouristTaxCommandHandler } from '@Contexts/Listings/Application/Commands/DeclareTouristTax/DeclareTouristTaxCommandHandler';
import { DraftListingCommandEvent } from '@Contexts/Listings/Application/Commands/DraftListing/DraftListingCommandEvent';
import { DraftListingCommandHandler } from '@Contexts/Listings/Application/Commands/DraftListing/DraftListingCommandHandler';
import { PublishListingCommandEvent } from '@Contexts/Listings/Application/Commands/PublishListing/PublishListingCommandEvent';
import { PublishListingCommandHandler } from '@Contexts/Listings/Application/Commands/PublishListing/PublishListingCommandHandler';
import { SetBookingModeCommandEvent } from '@Contexts/Listings/Application/Commands/SetBookingMode/SetBookingModeCommandEvent';
import { SetBookingModeCommandHandler } from '@Contexts/Listings/Application/Commands/SetBookingMode/SetBookingModeCommandHandler';
import { LocateListingCommandEvent } from '@Contexts/Listings/Application/Commands/LocateListing/LocateListingCommandEvent';
import { LocateListingCommandHandler } from '@Contexts/Listings/Application/Commands/LocateListing/LocateListingCommandHandler';
import { SetStayLimitsCommandEvent } from '@Contexts/Listings/Application/Commands/SetStayLimits/SetStayLimitsCommandEvent';
import { SetStayLimitsCommandHandler } from '@Contexts/Listings/Application/Commands/SetStayLimits/SetStayLimitsCommandHandler';
import { SetSeasonalPriceCommandEvent } from '@Contexts/Listings/Application/Commands/SetSeasonalPrice/SetSeasonalPriceCommandEvent';
import { SetSeasonalPriceCommandHandler } from '@Contexts/Listings/Application/Commands/SetSeasonalPrice/SetSeasonalPriceCommandHandler';
import { SetSeasonalPriceInListingsCommandEvent } from '@Contexts/Listings/Application/Commands/SetSeasonalPriceInListings/SetSeasonalPriceInListingsCommandEvent';
import { SetSeasonalPriceInListingsCommandHandler } from '@Contexts/Listings/Application/Commands/SetSeasonalPriceInListings/SetSeasonalPriceInListingsCommandHandler';
import { ClearSeasonalPricesCommandEvent } from '@Contexts/Listings/Application/Commands/ClearSeasonalPrices/ClearSeasonalPricesCommandEvent';
import { ClearSeasonalPricesCommandHandler } from '@Contexts/Listings/Application/Commands/ClearSeasonalPrices/ClearSeasonalPricesCommandHandler';
import { SetDiscountsCommandEvent } from '@Contexts/Listings/Application/Commands/SetDiscounts/SetDiscountsCommandEvent';
import { SetDiscountsCommandHandler } from '@Contexts/Listings/Application/Commands/SetDiscounts/SetDiscountsCommandHandler';
import { SetBookingWindowCommandEvent } from '@Contexts/Listings/Application/Commands/SetBookingWindow/SetBookingWindowCommandEvent';
import { SetBookingWindowCommandHandler } from '@Contexts/Listings/Application/Commands/SetBookingWindow/SetBookingWindowCommandHandler';
import { SetArrivalDaysCommandEvent } from '@Contexts/Listings/Application/Commands/SetArrivalDays/SetArrivalDaysCommandEvent';
import { SetArrivalDaysCommandHandler } from '@Contexts/Listings/Application/Commands/SetArrivalDays/SetArrivalDaysCommandHandler';
import { SuspendListingCommandEvent } from '@Contexts/Listings/Application/Commands/SuspendListing/SuspendListingCommandEvent';
import { SuspendListingCommandHandler } from '@Contexts/Listings/Application/Commands/SuspendListing/SuspendListingCommandHandler';
import { MoveListingToOrganisationCommandEvent } from '@Contexts/Listings/Application/Commands/MoveListingToOrganisation/MoveListingToOrganisationCommandEvent';
import { MoveListingToOrganisationCommandHandler } from '@Contexts/Listings/Application/Commands/MoveListingToOrganisation/MoveListingToOrganisationCommandHandler';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IHosts } from '@Contexts/Listings/Application/Ports/IHosts';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { GetListingQueryHandler } from '@Contexts/Listings/Application/Queries/GetListing/GetListingQueryHandler';
import { GetMyListingsQueryHandler } from '@Contexts/Listings/Application/Queries/GetMyListings/GetMyListingsQueryHandler';
import { GetNightlyPricesQueryHandler } from '@Contexts/Listings/Application/Queries/GetNightlyPrices/GetNightlyPricesQueryHandler';
import { PostgresListingQueries } from '@Contexts/Listings/Infrastructure/PostgresListingQueries';
import { PostgresListings } from '@Contexts/Listings/Infrastructure/PostgresListings';

/**
 * The Listings context, wired to the database the application keeps its state in. `hosts` answers whether
 * an account is a host: the composition root gives the adapter over Accounts' read model (ADR 3). `collaborators`
 * answers whether an account owns an organisation, for a move into it (ADR 26). It returns the module and the read
 * model, which the composition root gives to Booking's search (ADR 4).
 */
export function listingsWiring(
  database: PostgresDatabase,
  hosts: IHosts,
  collaborators: ICollaborators,
): { module: Module; listingQueries: IListingQueries } {
  const listings = new PostgresListings(database);
  const listingQueries = new PostgresListingQueries(database);
  const favourites = new PostgresFavourites(database);
  const favouriteQueries = new PostgresFavouriteQueries(database);

  const module = new Module({
    name: 'Listings',
    commands: [
      { event: DraftListingCommandEvent, handlers: [new DraftListingCommandHandler(listings, hosts)] },
      { event: DescribeListingCommandEvent, handlers: [new DescribeListingCommandHandler(listings, collaborators)] },
      { event: PublishListingCommandEvent, handlers: [new PublishListingCommandHandler(listings, collaborators)] },
      { event: SuspendListingCommandEvent, handlers: [new SuspendListingCommandHandler(listings, collaborators)] },
      { event: SetStayLimitsCommandEvent, handlers: [new SetStayLimitsCommandHandler(listings, collaborators)] },
      { event: SetSeasonalPriceCommandEvent, handlers: [new SetSeasonalPriceCommandHandler(listings, collaborators)] },
      {
        event: SetSeasonalPriceInListingsCommandEvent,
        handlers: [new SetSeasonalPriceInListingsCommandHandler(listings)],
      },
      {
        event: ClearSeasonalPricesCommandEvent,
        handlers: [new ClearSeasonalPricesCommandHandler(listings, collaborators)],
      },
      { event: SetDiscountsCommandEvent, handlers: [new SetDiscountsCommandHandler(listings, collaborators)] },
      { event: SetBookingWindowCommandEvent, handlers: [new SetBookingWindowCommandHandler(listings, collaborators)] },
      { event: SetArrivalDaysCommandEvent, handlers: [new SetArrivalDaysCommandHandler(listings, collaborators)] },
      {
        event: DeclareTouristTaxCommandEvent,
        handlers: [new DeclareTouristTaxCommandHandler(listings, collaborators)],
      },
      { event: SetBookingModeCommandEvent, handlers: [new SetBookingModeCommandHandler(listings, collaborators)] },
      { event: DeclareAmenitiesCommandEvent, handlers: [new DeclareAmenitiesCommandHandler(listings, collaborators)] },
      {
        event: DeclareHouseRulesCommandEvent,
        handlers: [new DeclareHouseRulesCommandHandler(listings, collaborators)],
      },
      { event: LocateListingCommandEvent, handlers: [new LocateListingCommandHandler(listings, collaborators)] },
      { event: ArchiveListingCommandEvent, handlers: [new ArchiveListingCommandHandler(listings, collaborators)] },
      {
        event: MoveListingToOrganisationCommandEvent,
        handlers: [new MoveListingToOrganisationCommandHandler(listings, collaborators)],
      },
      { event: FavouriteListingCommandEvent, handlers: [new FavouriteListingCommandHandler(listings, favourites)] },
      { event: UnfavouriteListingCommandEvent, handlers: [new UnfavouriteListingCommandHandler(favourites)] },
    ],
    queries: [
      new GetListingQueryHandler(listingQueries, collaborators),
      new GetMyListingsQueryHandler(listingQueries, collaborators),
      new GetMyFavouritesQueryHandler(favouriteQueries),
      new GetNightlyPricesQueryHandler(listingQueries, collaborators),
    ],
  });
  return { module, listingQueries };
}
