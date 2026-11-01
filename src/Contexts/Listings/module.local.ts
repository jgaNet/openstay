import { Module } from '@Architecture/Application';

import { applicationDatabase } from '@Bootstrap/Fastify/database';

import { accountRoles, organisationOwners } from '@Contexts/Accounts/module.local';
import { ListingMovedToOrganisationEvent } from '@Contexts/Listings/Domain/Listing/Events/OrganisationEvents';
import { ListingMovedToOrganisationHandler } from '@Contexts/Listings/Application/Events/ListingMovedToOrganisationHandler';
import {
  MoveListingToOrganisationCommandEvent,
  MoveListingToOrganisationCommandHandler,
} from '@Contexts/Listings/Application/Commands';
import {
  ArchiveListingCommandEvent,
  DeclareAmenitiesCommandEvent,
  DeclareAmenitiesCommandHandler,
  DeclareHouseRulesCommandEvent,
  DeclareHouseRulesCommandHandler,
  ArchiveListingCommandHandler,
  DeclareTouristTaxCommandEvent,
  DeclareTouristTaxCommandHandler,
  DescribeListingCommandEvent,
  DescribeListingCommandHandler,
  DraftListingCommandEvent,
  DraftListingCommandHandler,
  PublishListingCommandEvent,
  PublishListingCommandHandler,
  SetBookingModeCommandEvent,
  SetBookingModeCommandHandler,
  SetStayLimitsCommandEvent,
  SetStayLimitsCommandHandler,
  SetSeasonalPriceCommandEvent,
  SetSeasonalPriceCommandHandler,
  ClearSeasonalPricesCommandEvent,
  ClearSeasonalPricesCommandHandler,
  SetSeasonalPriceInListingsCommandEvent,
  SetSeasonalPriceInListingsCommandHandler,
  SetDiscountsCommandEvent,
  SetDiscountsCommandHandler,
  SetBookingWindowCommandEvent,
  SetBookingWindowCommandHandler,
  SetArrivalDaysCommandEvent,
  SetArrivalDaysCommandHandler,
  SuspendListingCommandEvent,
  SuspendListingCommandHandler,
} from '@Contexts/Listings/Application/Commands';
import {
  FavouriteListingCommandEvent,
  FavouriteListingCommandHandler,
  UnfavouriteListingCommandEvent,
  UnfavouriteListingCommandHandler,
  LocateListingCommandEvent,
  LocateListingCommandHandler,
} from '@Contexts/Listings/Application/Commands';
import {
  GetListingQueryHandler,
  GetMyFavouritesQueryHandler,
  GetMyListingsQueryHandler,
  GetNightlyPricesQueryHandler,
} from '@Contexts/Listings/Application/Queries';
import { SqliteListingRepository } from '@Contexts/Listings/Infrastructure/Sqlite/SqliteListingRepository';
import { SqliteListingQueries } from '@Contexts/Listings/Infrastructure/Sqlite/SqliteListingQueries';
import { SqliteFavouritesRepository } from '@Contexts/Listings/Infrastructure/Sqlite/SqliteFavouritesRepository';
import { SqliteFavouriteQueries } from '@Contexts/Listings/Infrastructure/Sqlite/SqliteFavouriteQueries';
import { AccountsHosts } from '@Contexts/Listings/Infrastructure/Accounts/AccountsHosts';
import { AccountsCollaborators } from '@Contexts/Listings/Infrastructure/Accounts/AccountsCollaborators';

/** The listings' repository and read side, over the application's database. */
const listings = new SqliteListingRepository(applicationDatabase);
const queries = new SqliteListingQueries(applicationDatabase);

/** A traveller's favourites: their repository and their read side, over the same database. */
const favourites = new SqliteFavouritesRepository(applicationDatabase);
const favouriteQueries = new SqliteFavouriteQueries(applicationDatabase);

/** The published listings, as Booking's search reads them: the one read side another context is given (ARCH-WIRING). */
export const publishedListingQueries = queries;

/** A listing's terms by id, as Booking's calendar and its host check read them, seen only as its rule allows. */
export const listingTermsQueries = queries;

/** Who is a host is Accounts' fact, asked through Listings' own Hosts port. */
const hosts = new AccountsHosts(accountRoles);

/** Who owns an organisation is Accounts' fact, asked through Listings' own Collaborators port. */
const collaborators = new AccountsCollaborators(organisationOwners);

export const localListingsModule = new Module({
  name: 'Listings',
  commands: [
    { event: DraftListingCommandEvent, handlers: [new DraftListingCommandHandler(listings, hosts)] },
    { event: DescribeListingCommandEvent, handlers: [new DescribeListingCommandHandler(listings)] },
    { event: SetBookingModeCommandEvent, handlers: [new SetBookingModeCommandHandler(listings)] },
    { event: SetStayLimitsCommandEvent, handlers: [new SetStayLimitsCommandHandler(listings)] },
    { event: SetSeasonalPriceCommandEvent, handlers: [new SetSeasonalPriceCommandHandler(listings)] },
    { event: ClearSeasonalPricesCommandEvent, handlers: [new ClearSeasonalPricesCommandHandler(listings)] },
    {
      event: SetSeasonalPriceInListingsCommandEvent,
      handlers: [new SetSeasonalPriceInListingsCommandHandler(listings)],
    },
    { event: SetDiscountsCommandEvent, handlers: [new SetDiscountsCommandHandler(listings)] },
    { event: SetBookingWindowCommandEvent, handlers: [new SetBookingWindowCommandHandler(listings)] },
    { event: SetArrivalDaysCommandEvent, handlers: [new SetArrivalDaysCommandHandler(listings)] },
    { event: LocateListingCommandEvent, handlers: [new LocateListingCommandHandler(listings)] },
    { event: DeclareTouristTaxCommandEvent, handlers: [new DeclareTouristTaxCommandHandler(listings)] },
    { event: DeclareAmenitiesCommandEvent, handlers: [new DeclareAmenitiesCommandHandler(listings)] },
    { event: DeclareHouseRulesCommandEvent, handlers: [new DeclareHouseRulesCommandHandler(listings)] },
    { event: PublishListingCommandEvent, handlers: [new PublishListingCommandHandler(listings)] },
    { event: SuspendListingCommandEvent, handlers: [new SuspendListingCommandHandler(listings)] },
    {
      event: MoveListingToOrganisationCommandEvent,
      handlers: [new MoveListingToOrganisationCommandHandler(listings, collaborators)],
    },
    { event: ArchiveListingCommandEvent, handlers: [new ArchiveListingCommandHandler(listings)] },
    { event: FavouriteListingCommandEvent, handlers: [new FavouriteListingCommandHandler(listings, favourites)] },
    { event: UnfavouriteListingCommandEvent, handlers: [new UnfavouriteListingCommandHandler(favourites)] },
  ],
  domainEvents: [{ event: ListingMovedToOrganisationEvent, handlers: [new ListingMovedToOrganisationHandler()] }],
  queries: [
    new GetListingQueryHandler(queries),
    new GetMyListingsQueryHandler(queries),
    new GetMyFavouritesQueryHandler(favouriteQueries),
    new GetNightlyPricesQueryHandler(queries),
  ],
});
