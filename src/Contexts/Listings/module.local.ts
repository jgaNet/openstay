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
import { ITermsAcceptances } from '@Contexts/Listings/Application/Ports/ITermsAcceptances';
import { IApprovals } from '@Contexts/Listings/Application/Ports/IApprovals';
import { PublishListingCommandHandler } from '@Contexts/Listings/Application/Commands/PublishListing/PublishListingCommandHandler';
import { SetBookingModeCommandEvent } from '@Contexts/Listings/Application/Commands/SetBookingMode/SetBookingModeCommandEvent';
import { SetBookingModeCommandHandler } from '@Contexts/Listings/Application/Commands/SetBookingMode/SetBookingModeCommandHandler';
import { LocateListingCommandEvent } from '@Contexts/Listings/Application/Commands/LocateListing/LocateListingCommandEvent';
import { LocateListingCommandHandler } from '@Contexts/Listings/Application/Commands/LocateListing/LocateListingCommandHandler';
import { SetListingCountryCommandEvent } from '@Contexts/Listings/Application/Commands/SetListingCountry/SetListingCountryCommandEvent';
import { SetListingCountryCommandHandler } from '@Contexts/Listings/Application/Commands/SetListingCountry/SetListingCountryCommandHandler';
import { TranslateListingCommandEvent } from '@Contexts/Listings/Application/Commands/TranslateListing/TranslateListingCommandEvent';
import { TranslateListingCommandHandler } from '@Contexts/Listings/Application/Commands/TranslateListing/TranslateListingCommandHandler';
import { SetListingDefaultLanguageCommandEvent } from '@Contexts/Listings/Application/Commands/SetListingDefaultLanguage/SetListingDefaultLanguageCommandEvent';
import { SetListingDefaultLanguageCommandHandler } from '@Contexts/Listings/Application/Commands/SetListingDefaultLanguage/SetListingDefaultLanguageCommandHandler';
import { SetListingCurrencyCommandEvent } from '@Contexts/Listings/Application/Commands/SetListingCurrency/SetListingCurrencyCommandEvent';
import { SetListingCurrencyCommandHandler } from '@Contexts/Listings/Application/Commands/SetListingCurrency/SetListingCurrencyCommandHandler';
import { IListingCommitments } from '@Contexts/Listings/Application/Ports/IListingCommitments';
import { GetListingTranslationsQueryHandler } from '@Contexts/Listings/Application/Queries/GetListingTranslations/GetListingTranslationsQueryHandler';
import { SetRegistrationNumberCommandEvent } from '@Contexts/Listings/Application/Commands/SetRegistrationNumber/SetRegistrationNumberCommandEvent';
import { SetRegistrationNumberCommandHandler } from '@Contexts/Listings/Application/Commands/SetRegistrationNumber/SetRegistrationNumberCommandHandler';
import { SetStayLimitsCommandEvent } from '@Contexts/Listings/Application/Commands/SetStayLimits/SetStayLimitsCommandEvent';
import { SetStayLimitsCommandHandler } from '@Contexts/Listings/Application/Commands/SetStayLimits/SetStayLimitsCommandHandler';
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
import { IListingPricing } from '@Contexts/Listings/Application/Ports/IListingPricing';
import { IListingRatings } from '@Contexts/Listings/Application/Ports/IListingRatings';
import { Clock } from '@SharedKernel/Application/Clock';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { GetListingQueryHandler } from '@Contexts/Listings/Application/Queries/GetListing/GetListingQueryHandler';
import { GetMyListingsQueryHandler } from '@Contexts/Listings/Application/Queries/GetMyListings/GetMyListingsQueryHandler';
import { PostgresListingQueries } from '@Contexts/Listings/Infrastructure/PostgresListingQueries';
import { PostgresListings } from '@Contexts/Listings/Infrastructure/PostgresListings';
import { AccountClosedIntegrationEventHandler } from '@Contexts/Listings/Application/Events/AccountClosedIntegrationEventHandler';
import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';
import { ReportUpheldIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';
import { ReinstateListingCommandEvent } from '@Contexts/Listings/Application/Commands/ReinstateListing/ReinstateListingCommandEvent';
import { VerifyListingCommandEvent } from '@Contexts/Listings/Application/Commands/VerifyListing/VerifyListingCommandEvent';
import { VerifyListingCommandHandler } from '@Contexts/Listings/Application/Commands/VerifyListing/VerifyListingCommandHandler';
import { ListingVerifiedHandler } from '@Contexts/Listings/Application/Events/ListingVerifiedHandler';
import { ReinstateListingCommandHandler } from '@Contexts/Listings/Application/Commands/ReinstateListing/ReinstateListingCommandHandler';
import { ReportUpheldIntegrationEventHandler } from '@Contexts/Listings/Application/Events/ReportUpheldIntegrationEventHandler';
import { IAdministrators } from '@Contexts/Listings/Application/Ports/IAdministrators';
import { ICityRegistrations } from '@Contexts/Listings/Application/Ports/ICityRegistrations';
import { ICityTouristTaxes } from '@Contexts/Listings/Application/Ports/ICityTouristTaxes';
import { ListingReinstatedHandler } from '@Contexts/Listings/Application/Events/ListingReinstatedHandler';
import { ListingReinstatedEvent, ListingVerifiedEvent } from '@Contexts/Listings/Domain/Listing/ListingEvents';

/**
 * The Listings context, wired to the database the application keeps its state in. `hosts` answers whether
 * an account is a host: the composition root gives the adapter over Accounts' read model (ADR 3). `collaborators`
 * answers whether an account owns an organisation, for a move into it (ADR 26). `pricing` answers the discounts and the
 * extra guest fee a listing shows, from Pricing (ADR 45). `ratings` answers a listing's rating, from Reviews' published reviews as of
 * `clock`'s day (ADR 61). `administrators` answers whether an account is an administrator, who alone reinstates a listing (ADR 3). `commitments` answers whether a listing has a booking or a quote still valid, from Booking, before its currency changes (ADR 86). It returns the module and the read model, which the composition root gives to Booking's search (ADR 4).
 */
export function listingsWiring(
  database: PostgresDatabase,
  hosts: IHosts,
  collaborators: ICollaborators,
  pricing: IListingPricing,
  ratings: IListingRatings,
  clock: Clock,
  administrators: IAdministrators,
  cityRegistrations: ICityRegistrations,
  cityTouristTaxes: ICityTouristTaxes,
  commitments: IListingCommitments,
  termsAcceptances: ITermsAcceptances,
  approvals: IApprovals,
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
      {
        event: PublishListingCommandEvent,
        handlers: [
          new PublishListingCommandHandler(
            listings,
            collaborators,
            cityRegistrations,
            clock,
            termsAcceptances,
            approvals,
          ),
        ],
      },
      { event: SuspendListingCommandEvent, handlers: [new SuspendListingCommandHandler(listings, collaborators)] },
      { event: SetStayLimitsCommandEvent, handlers: [new SetStayLimitsCommandHandler(listings, collaborators)] },
      {
        event: SetRegistrationNumberCommandEvent,
        handlers: [new SetRegistrationNumberCommandHandler(listings, collaborators)],
      },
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
      {
        event: SetListingCountryCommandEvent,
        handlers: [new SetListingCountryCommandHandler(listings, collaborators)],
      },
      {
        event: TranslateListingCommandEvent,
        handlers: [new TranslateListingCommandHandler(listings, collaborators)],
      },
      {
        event: SetListingDefaultLanguageCommandEvent,
        handlers: [new SetListingDefaultLanguageCommandHandler(listings, collaborators)],
      },
      {
        event: SetListingCurrencyCommandEvent,
        handlers: [new SetListingCurrencyCommandHandler(listings, collaborators, commitments, clock)],
      },
      {
        event: ArchiveListingCommandEvent,
        handlers: [new ArchiveListingCommandHandler(listings, collaborators, approvals, clock)],
      },
      {
        event: MoveListingToOrganisationCommandEvent,
        handlers: [new MoveListingToOrganisationCommandHandler(listings, collaborators)],
      },
      { event: FavouriteListingCommandEvent, handlers: [new FavouriteListingCommandHandler(listings, favourites)] },
      { event: UnfavouriteListingCommandEvent, handlers: [new UnfavouriteListingCommandHandler(favourites)] },
      {
        event: ReinstateListingCommandEvent,
        handlers: [new ReinstateListingCommandHandler(listings, administrators)],
      },
      { event: VerifyListingCommandEvent, handlers: [new VerifyListingCommandHandler(listings, administrators)] },
    ],
    queries: [
      new GetListingQueryHandler(listingQueries, collaborators, pricing, ratings, hosts, cityTouristTaxes, clock),
      new GetMyListingsQueryHandler(listingQueries, collaborators, pricing),
      new GetListingTranslationsQueryHandler(listingQueries, collaborators),
      new GetMyFavouritesQueryHandler(favouriteQueries),
    ],
    integrationEvents: [
      {
        event: AccountClosedIntegrationEvent,
        handlers: [new AccountClosedIntegrationEventHandler(listings, favourites)],
      },
      {
        event: ReportUpheldIntegrationEvent,
        handlers: [new ReportUpheldIntegrationEventHandler(listings)],
      },
    ],
    domainEvents: [
      { event: ListingReinstatedEvent, handlers: [new ListingReinstatedHandler()] },
      { event: ListingVerifiedEvent, handlers: [new ListingVerifiedHandler()] },
    ],
  });
  return { module, listingQueries };
}
