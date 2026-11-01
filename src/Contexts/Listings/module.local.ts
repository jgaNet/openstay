import { Module } from '@Architecture/Application';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { accountRoles, organisationOwners } from '@Contexts/Accounts/module.local';
import { ArchiveListingCommandEvent } from '@Contexts/Listings/Application/Commands/ArchiveListing/ArchiveListingCommandEvent';
import { ArchiveListingCommandHandler } from '@Contexts/Listings/Application/Commands/ArchiveListing/ArchiveListingCommandHandler';
import { LocateListingCommandEvent } from '@Contexts/Listings/Application/Commands/LocateListing/LocateListingCommandEvent';
import { LocateListingCommandHandler } from '@Contexts/Listings/Application/Commands/LocateListing/LocateListingCommandHandler';
import { SetBookingModeCommandEvent } from '@Contexts/Listings/Application/Commands/SetBookingMode/SetBookingModeCommandEvent';
import { SetBookingModeCommandHandler } from '@Contexts/Listings/Application/Commands/SetBookingMode/SetBookingModeCommandHandler';
import { DeclareAmenitiesCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareAmenities/DeclareAmenitiesCommandEvent';
import { DeclareAmenitiesCommandHandler } from '@Contexts/Listings/Application/Commands/DeclareAmenities/DeclareAmenitiesCommandHandler';
import { DeclareHouseRulesCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareHouseRules/DeclareHouseRulesCommandEvent';
import { DeclareHouseRulesCommandHandler } from '@Contexts/Listings/Application/Commands/DeclareHouseRules/DeclareHouseRulesCommandHandler';
import { DeclareTouristTaxCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareTouristTax/DeclareTouristTaxCommandEvent';
import { DeclareTouristTaxCommandHandler } from '@Contexts/Listings/Application/Commands/DeclareTouristTax/DeclareTouristTaxCommandHandler';
import { DescribeListingCommandEvent } from '@Contexts/Listings/Application/Commands/DescribeListing/DescribeListingCommandEvent';
import { DescribeListingCommandHandler } from '@Contexts/Listings/Application/Commands/DescribeListing/DescribeListingCommandHandler';
import { DraftListingCommandEvent } from '@Contexts/Listings/Application/Commands/DraftListing/DraftListingCommandEvent';
import { DraftListingCommandHandler } from '@Contexts/Listings/Application/Commands/DraftListing/DraftListingCommandHandler';
import { PublishListingCommandEvent } from '@Contexts/Listings/Application/Commands/PublishListing/PublishListingCommandEvent';
import { PublishListingCommandHandler } from '@Contexts/Listings/Application/Commands/PublishListing/PublishListingCommandHandler';
import { SetStayLimitsCommandEvent } from '@Contexts/Listings/Application/Commands/SetStayLimits/SetStayLimitsCommandEvent';
import { SetStayLimitsCommandHandler } from '@Contexts/Listings/Application/Commands/SetStayLimits/SetStayLimitsCommandHandler';
import { SuspendListingCommandEvent } from '@Contexts/Listings/Application/Commands/SuspendListing/SuspendListingCommandEvent';
import { SuspendListingCommandHandler } from '@Contexts/Listings/Application/Commands/SuspendListing/SuspendListingCommandHandler';
import { FavouriteListingCommandEvent } from '@Contexts/Listings/Application/Commands/FavouriteListing/FavouriteListingCommandEvent';
import { FavouriteListingCommandHandler } from '@Contexts/Listings/Application/Commands/FavouriteListing/FavouriteListingCommandHandler';
import { UnfavouriteListingCommandEvent } from '@Contexts/Listings/Application/Commands/UnfavouriteListing/UnfavouriteListingCommandEvent';
import { UnfavouriteListingCommandHandler } from '@Contexts/Listings/Application/Commands/UnfavouriteListing/UnfavouriteListingCommandHandler';
import { GetMyFavouritesQueryHandler } from '@Contexts/Listings/Application/Queries/GetMyFavourites/GetMyFavouritesQueryHandler';
import { GetListingQueryHandler } from '@Contexts/Listings/Application/Queries/GetListing/GetListingQueryHandler';
import { GetMyListingsQueryHandler } from '@Contexts/Listings/Application/Queries/GetMyListings/GetMyListingsQueryHandler';
import { SetSeasonalPriceCommandEvent } from '@Contexts/Listings/Application/Commands/SetSeasonalPrice/SetSeasonalPriceCommandEvent';
import { SetSeasonalPriceCommandHandler } from '@Contexts/Listings/Application/Commands/SetSeasonalPrice/SetSeasonalPriceCommandHandler';
import { SetDiscountsCommandEvent } from '@Contexts/Listings/Application/Commands/SetDiscounts/SetDiscountsCommandEvent';
import { SetDiscountsCommandHandler } from '@Contexts/Listings/Application/Commands/SetDiscounts/SetDiscountsCommandHandler';
import { SetBookingWindowCommandEvent } from '@Contexts/Listings/Application/Commands/SetBookingWindow/SetBookingWindowCommandEvent';
import { SetBookingWindowCommandHandler } from '@Contexts/Listings/Application/Commands/SetBookingWindow/SetBookingWindowCommandHandler';
import { SetArrivalDaysCommandEvent } from '@Contexts/Listings/Application/Commands/SetArrivalDays/SetArrivalDaysCommandEvent';
import { SetArrivalDaysCommandHandler } from '@Contexts/Listings/Application/Commands/SetArrivalDays/SetArrivalDaysCommandHandler';
import { SetSeasonalPriceInListingsCommandEvent } from '@Contexts/Listings/Application/Commands/SetSeasonalPriceInListings/SetSeasonalPriceInListingsCommandEvent';
import { SetSeasonalPriceInListingsCommandHandler } from '@Contexts/Listings/Application/Commands/SetSeasonalPriceInListings/SetSeasonalPriceInListingsCommandHandler';
import { ClearSeasonalPricesCommandEvent } from '@Contexts/Listings/Application/Commands/ClearSeasonalPrices/ClearSeasonalPricesCommandEvent';
import { ClearSeasonalPricesCommandHandler } from '@Contexts/Listings/Application/Commands/ClearSeasonalPrices/ClearSeasonalPricesCommandHandler';
import { GetNightlyPricesQueryHandler } from '@Contexts/Listings/Application/Queries/GetNightlyPrices/GetNightlyPricesQueryHandler';
import { AccountsHosts } from '@Contexts/Listings/Infrastructure/AccountsHosts';
import { AccountsCollaborators } from '@Contexts/Listings/Infrastructure/AccountsCollaborators';
import { MoveListingToOrganisationCommandEvent } from '@Contexts/Listings/Application/Commands/MoveListingToOrganisation/MoveListingToOrganisationCommandEvent';
import { MoveListingToOrganisationCommandHandler } from '@Contexts/Listings/Application/Commands/MoveListingToOrganisation/MoveListingToOrganisationCommandHandler';
import { PublishListingMovedToOrganisationHandler } from '@Contexts/Listings/Application/Events/PublishListingMovedToOrganisationHandler';
import { ListingMovedToOrganisationEvent } from '@Contexts/Listings/Domain/Listing/Events/ListingEvents';
import { SqliteListings } from '@Contexts/Listings/Infrastructure/SqliteListings';
import { SqliteFavourites } from '@Contexts/Listings/Infrastructure/SqliteFavourites';
import { IPublishedListings } from '@Contexts/Listings/Domain/Ports/IPublishedListings';
import { ITermsOfListings } from '@Contexts/Listings/Domain/Ports/ITermsOfListings';

const listings = new SqliteListings(SqliteDatabase.shared);
const hosts = new AccountsHosts(accountRoles);
// Whether a caller owns the organisation a listing moves into: Accounts says, through the port Listings owns (ADR 27).
const collaborators = new AccountsCollaborators(organisationOwners);
// The favourites are in the same database as the listings they point at, so the list is read through a join (ADR 17).
const favourites = new SqliteFavourites(SqliteDatabase.shared);

/** What Booking's search reads of the published listings, in Listings' own words (ADR 4). */
export const publishedListings: IPublishedListings = listings;

/** What Booking reads of any listing's terms: its host, its state and its stay limits (ADR 5). */
export const termsOfListings: ITermsOfListings = listings;

/** The Listings context: its commands, its queries, and the port it asks Accounts through (ADR 3). */
export const localListingsModule = new Module({
  name: 'Listings',
  commands: [
    { event: DraftListingCommandEvent, handlers: [new DraftListingCommandHandler(listings, hosts)] },
    { event: DescribeListingCommandEvent, handlers: [new DescribeListingCommandHandler(listings)] },
    { event: PublishListingCommandEvent, handlers: [new PublishListingCommandHandler(listings)] },
    { event: SuspendListingCommandEvent, handlers: [new SuspendListingCommandHandler(listings)] },
    { event: ArchiveListingCommandEvent, handlers: [new ArchiveListingCommandHandler(listings)] },
    { event: SetStayLimitsCommandEvent, handlers: [new SetStayLimitsCommandHandler(listings)] },
    { event: DeclareTouristTaxCommandEvent, handlers: [new DeclareTouristTaxCommandHandler(listings)] },
    { event: DeclareAmenitiesCommandEvent, handlers: [new DeclareAmenitiesCommandHandler(listings)] },
    { event: DeclareHouseRulesCommandEvent, handlers: [new DeclareHouseRulesCommandHandler(listings)] },
    { event: SetBookingModeCommandEvent, handlers: [new SetBookingModeCommandHandler(listings)] },
    { event: LocateListingCommandEvent, handlers: [new LocateListingCommandHandler(listings)] },
    { event: SetSeasonalPriceCommandEvent, handlers: [new SetSeasonalPriceCommandHandler(listings)] },
    {
      event: SetSeasonalPriceInListingsCommandEvent,
      handlers: [new SetSeasonalPriceInListingsCommandHandler(listings)],
    },
    { event: ClearSeasonalPricesCommandEvent, handlers: [new ClearSeasonalPricesCommandHandler(listings)] },
    { event: SetDiscountsCommandEvent, handlers: [new SetDiscountsCommandHandler(listings)] },
    { event: SetBookingWindowCommandEvent, handlers: [new SetBookingWindowCommandHandler(listings)] },
    { event: SetArrivalDaysCommandEvent, handlers: [new SetArrivalDaysCommandHandler(listings)] },
    { event: FavouriteListingCommandEvent, handlers: [new FavouriteListingCommandHandler(listings, favourites)] },
    { event: UnfavouriteListingCommandEvent, handlers: [new UnfavouriteListingCommandHandler(favourites)] },
    {
      event: MoveListingToOrganisationCommandEvent,
      handlers: [new MoveListingToOrganisationCommandHandler(listings, collaborators)],
    },
  ],
  domainEvents: [
    { event: ListingMovedToOrganisationEvent, handlers: [new PublishListingMovedToOrganisationHandler()] },
  ],
  queries: [
    new GetListingQueryHandler(listings),
    new GetMyListingsQueryHandler(listings),
    new GetNightlyPricesQueryHandler(listings),
    new GetMyFavouritesQueryHandler(favourites),
  ],
});
