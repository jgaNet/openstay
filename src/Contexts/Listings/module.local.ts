import { Module } from '@Architecture/Application';

import { applicationDatabase } from '@Bootstrap/Fastify/database';

import { accountRoles, organisationMembers, organisationOwners } from '@Contexts/Accounts/module.local';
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
import { PostgresListingRepository } from '@Contexts/Listings/Infrastructure/Postgres/PostgresListingRepository';
import { PostgresListingQueries } from '@Contexts/Listings/Infrastructure/Postgres/PostgresListingQueries';
import { PostgresFavouritesRepository } from '@Contexts/Listings/Infrastructure/Postgres/PostgresFavouritesRepository';
import { PostgresFavouriteQueries } from '@Contexts/Listings/Infrastructure/Postgres/PostgresFavouriteQueries';
import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountsIntegrationEvents';
import { AccountClosedIntegrationEventHandler } from '@Contexts/Listings/Application/Events/AccountClosedIntegrationEventHandler';
import { AccountsHosts } from '@Contexts/Listings/Infrastructure/Accounts/AccountsHosts';
import { AccountsCollaborators } from '@Contexts/Listings/Infrastructure/Accounts/AccountsCollaborators';
import {
  ExtraGuestFeeSetIntegrationEvent,
  LastMinuteDiscountSetIntegrationEvent,
  NightlyPricesSetIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/PricingIntegrationEvents';
import { NightlyPricesSetIntegrationEventHandler } from '@Contexts/Listings/Application/Events/NightlyPricesSetIntegrationEventHandler';
import { ExtraGuestFeeSetIntegrationEventHandler } from '@Contexts/Listings/Application/Events/ExtraGuestFeeSetIntegrationEventHandler';
import { PostgresExtraGuestFeeCopies } from '@Contexts/Listings/Infrastructure/Postgres/PostgresExtraGuestFeeCopies';
import { LastMinuteDiscountSetIntegrationEventHandler } from '@Contexts/Listings/Application/Events/LastMinuteDiscountSetIntegrationEventHandler';
import { PostgresLastMinuteDiscountCopies } from '@Contexts/Listings/Infrastructure/Postgres/PostgresLastMinuteDiscountCopies';

/** The listings' repository and read side, over the application's database. */
const listings = new PostgresListingRepository(applicationDatabase);
const queries = new PostgresListingQueries(applicationDatabase);

/** Listings' copy of each extra-guest fee Pricing set, kept for its own page (docs/adr/0043-the-extra-guest-fee.md). */
const extraGuestFeeCopies = new PostgresExtraGuestFeeCopies(applicationDatabase);

/** Listings' copy of each last-minute discount Pricing set, kept for its own page (docs/adr/0044-the-last-minute-discount.md). */
const lastMinuteDiscountCopies = new PostgresLastMinuteDiscountCopies(applicationDatabase);

/** A traveller's favourites: their repository and their read side, over the same database. */
const favourites = new PostgresFavouritesRepository(applicationDatabase);
const favouriteQueries = new PostgresFavouriteQueries(applicationDatabase);

/** The published listings, as Booking's search reads them: the one read side another context is given (ARCH-WIRING). */
export const publishedListingQueries = queries;

/** A listing's terms by id, as Booking's calendar and its host check read them, seen only as its rule allows. */
export const listingTermsQueries = queries;

/** A listing's host and organisation by id, as Pricing asks them before it prices the listing (ListingHosts). */
export const listingHostQueries = queries;

/** Who is a host is Accounts' fact, asked through Listings' own Hosts port. */
const hosts = new AccountsHosts(accountRoles);

/** Who owns an organisation, and who is a member of it, is Accounts' fact, asked through Listings' own Collaborators port. */
const collaborators = new AccountsCollaborators(organisationOwners, organisationMembers);

export const localListingsModule = new Module({
  name: 'Listings',
  commands: [
    { event: DraftListingCommandEvent, handlers: [new DraftListingCommandHandler(listings, hosts)] },
    { event: DescribeListingCommandEvent, handlers: [new DescribeListingCommandHandler(listings, collaborators)] },
    { event: SetBookingModeCommandEvent, handlers: [new SetBookingModeCommandHandler(listings, collaborators)] },
    { event: SetStayLimitsCommandEvent, handlers: [new SetStayLimitsCommandHandler(listings, collaborators)] },
    {
      event: SetSeasonalPriceCommandEvent,
      handlers: [new SetSeasonalPriceCommandHandler(listings, collaborators)],
    },
    {
      event: ClearSeasonalPricesCommandEvent,
      handlers: [new ClearSeasonalPricesCommandHandler(listings, collaborators)],
    },
    {
      event: SetSeasonalPriceInListingsCommandEvent,
      handlers: [new SetSeasonalPriceInListingsCommandHandler(listings)],
    },
    { event: SetDiscountsCommandEvent, handlers: [new SetDiscountsCommandHandler(listings, collaborators)] },
    { event: SetBookingWindowCommandEvent, handlers: [new SetBookingWindowCommandHandler(listings, collaborators)] },
    { event: SetArrivalDaysCommandEvent, handlers: [new SetArrivalDaysCommandHandler(listings, collaborators)] },
    { event: LocateListingCommandEvent, handlers: [new LocateListingCommandHandler(listings, collaborators)] },
    {
      event: DeclareTouristTaxCommandEvent,
      handlers: [new DeclareTouristTaxCommandHandler(listings, collaborators)],
    },
    { event: DeclareAmenitiesCommandEvent, handlers: [new DeclareAmenitiesCommandHandler(listings, collaborators)] },
    {
      event: DeclareHouseRulesCommandEvent,
      handlers: [new DeclareHouseRulesCommandHandler(listings, collaborators)],
    },
    { event: PublishListingCommandEvent, handlers: [new PublishListingCommandHandler(listings, collaborators)] },
    { event: SuspendListingCommandEvent, handlers: [new SuspendListingCommandHandler(listings, collaborators)] },
    {
      event: MoveListingToOrganisationCommandEvent,
      handlers: [new MoveListingToOrganisationCommandHandler(listings, collaborators)],
    },
    { event: ArchiveListingCommandEvent, handlers: [new ArchiveListingCommandHandler(listings, collaborators)] },
    { event: FavouriteListingCommandEvent, handlers: [new FavouriteListingCommandHandler(listings, favourites)] },
    { event: UnfavouriteListingCommandEvent, handlers: [new UnfavouriteListingCommandHandler(favourites)] },
  ],
  domainEvents: [{ event: ListingMovedToOrganisationEvent, handlers: [new ListingMovedToOrganisationHandler()] }],
  integrationEvents: [
    {
      event: AccountClosedIntegrationEvent,
      handlers: [new AccountClosedIntegrationEventHandler(listings, favourites)],
    },
    {
      event: ExtraGuestFeeSetIntegrationEvent,
      handlers: [new ExtraGuestFeeSetIntegrationEventHandler(extraGuestFeeCopies)],
    },
    {
      event: LastMinuteDiscountSetIntegrationEvent,
      handlers: [new LastMinuteDiscountSetIntegrationEventHandler(lastMinuteDiscountCopies)],
    },
    {
      event: NightlyPricesSetIntegrationEvent,
      handlers: [new NightlyPricesSetIntegrationEventHandler(listings)],
    },
  ],
  queries: [
    new GetListingQueryHandler(queries, collaborators),
    new GetMyListingsQueryHandler(queries, collaborators),
    new GetMyFavouritesQueryHandler(favouriteQueries),
    new GetNightlyPricesQueryHandler(queries, collaborators),
  ],
});
