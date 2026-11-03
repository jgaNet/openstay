import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { accountRoles, organisationMemberships, organisationOwners } from '@Contexts/Accounts/module.local';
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
import { ActorsOfListings } from '@Contexts/Listings/Infrastructure/ActorsOfListings';
import { AccountsHosts } from '@Contexts/Listings/Infrastructure/AccountsHosts';
import { AccountsCollaborators } from '@Contexts/Listings/Infrastructure/AccountsCollaborators';
import { MoveListingToOrganisationCommandEvent } from '@Contexts/Listings/Application/Commands/MoveListingToOrganisation/MoveListingToOrganisationCommandEvent';
import { MoveListingToOrganisationCommandHandler } from '@Contexts/Listings/Application/Commands/MoveListingToOrganisation/MoveListingToOrganisationCommandHandler';
import { PublishListingMovedToOrganisationHandler } from '@Contexts/Listings/Application/Events/PublishListingMovedToOrganisationHandler';
import { ListingMovedToOrganisationEvent } from '@Contexts/Listings/Domain/Listing/Events/ListingEvents';
import { PricingAsExtraGuests } from '@Contexts/Listings/Infrastructure/PricingAsExtraGuests';
import { PricingAsOwnNightPrices } from '@Contexts/Listings/Infrastructure/PricingAsOwnNightPrices';
import { PricingAsLastMinute } from '@Contexts/Listings/Infrastructure/PricingAsLastMinute';
import { extraGuestFees, lastMinuteDiscounts, nightlyPrices } from '@Contexts/Pricing/module.local';
import { PostgresListings } from '@Contexts/Listings/Infrastructure/PostgresListings';
import { PostgresFavourites } from '@Contexts/Listings/Infrastructure/PostgresFavourites';
import { ForgetClosedAccountHandler } from '@Contexts/Listings/Application/Events/ForgetClosedAccountHandler';
import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';
import { IPublishedListings } from '@Contexts/Listings/Domain/Ports/IPublishedListings';
import { ITermsOfListings } from '@Contexts/Listings/Domain/Ports/ITermsOfListings';
import { IActorsOfListings } from '@Contexts/Listings/Domain/Ports/IActorsOfListings';
import { IFavouriteRecords } from '@Contexts/Listings/Domain/Ports/IFavouriteRecords';

const listings = new PostgresListings(PostgresDatabase.shared);
const hosts = new AccountsHosts(accountRoles);
// Whether a caller owns the organisation a listing moves into, and what a member may do on the listings of one: Accounts says,
// through the port Listings owns (ADR 27, ADR 28).
const collaborators = new AccountsCollaborators(organisationOwners, organisationMemberships);
// The favourites are in the same database as the listings they point at, so the list is read through a join (ADR 17).
const favourites = new PostgresFavourites(PostgresDatabase.shared);
/** What Accounts' export reads of a traveller's favourites, as Listings' read port (ADR 53). */
export const favouriteRecords: IFavouriteRecords = favourites;
// The fee per extra guest a listing shows is Pricing's fact, asked through the port Listings owns.
const extraGuests = new PricingAsExtraGuests(extraGuestFees);
// The last-minute discount a listing shows is Pricing's fact too, asked through the port Listings owns (feature 42).
const lastMinute = new PricingAsLastMinute(lastMinuteDiscounts);
// The nights a host priced one by one are Pricing's fact, asked through the port Listings owns (feature 45).
const ownNightPrices = new PricingAsOwnNightPrices(nightlyPrices);

/** What Booking's search reads of the published listings, in Listings' own words (ADR 4). */
export const publishedListings: IPublishedListings = listings;

/** What Booking reads of any listing's terms: its host, its state and its stay limits (ADR 5). */
export const termsOfListings: ITermsOfListings = listings;

/** What Payments reads of who acts for a listing: its host, or a member of its organisation (ADR 36). */
export const actorsOfListings: IActorsOfListings = new ActorsOfListings(listings, collaborators);

/** The Listings context: its commands, its queries, and the port it asks Accounts through (ADR 3). */
export const localListingsModule = new Module({
  name: 'Listings',
  commands: [
    { event: DraftListingCommandEvent, handlers: [new DraftListingCommandHandler(listings, hosts)] },
    { event: DescribeListingCommandEvent, handlers: [new DescribeListingCommandHandler(listings, collaborators)] },
    { event: PublishListingCommandEvent, handlers: [new PublishListingCommandHandler(listings, collaborators)] },
    { event: SuspendListingCommandEvent, handlers: [new SuspendListingCommandHandler(listings, collaborators)] },
    { event: ArchiveListingCommandEvent, handlers: [new ArchiveListingCommandHandler(listings, collaborators)] },
    { event: SetStayLimitsCommandEvent, handlers: [new SetStayLimitsCommandHandler(listings, collaborators)] },
    { event: DeclareTouristTaxCommandEvent, handlers: [new DeclareTouristTaxCommandHandler(listings, collaborators)] },
    { event: DeclareAmenitiesCommandEvent, handlers: [new DeclareAmenitiesCommandHandler(listings, collaborators)] },
    { event: DeclareHouseRulesCommandEvent, handlers: [new DeclareHouseRulesCommandHandler(listings, collaborators)] },
    { event: SetBookingModeCommandEvent, handlers: [new SetBookingModeCommandHandler(listings, collaborators)] },
    { event: LocateListingCommandEvent, handlers: [new LocateListingCommandHandler(listings, collaborators)] },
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
  // A closed account's listings are archived and its favourites forgotten (feature 50, ADR 54).
  integrationEvents: [
    {
      event: AccountClosedIntegrationEvent,
      handlers: [new ForgetClosedAccountHandler(listings, favourites)],
    },
  ],
  queries: [
    new GetListingQueryHandler(listings, collaborators, extraGuests, lastMinute),
    new GetMyListingsQueryHandler(listings, collaborators),
    new GetNightlyPricesQueryHandler(listings, collaborators, ownNightPrices),
    new GetMyFavouritesQueryHandler(favourites),
  ],
});
