import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ArchiveListingCommandEvent } from '@Contexts/Listings/Application/Commands/ArchiveListing/ArchiveListingCommandEvent';
import { ArchiveListingCommandHandler } from '@Contexts/Listings/Application/Commands/ArchiveListing/ArchiveListingCommandHandler';
import { DescribeListingCommandEvent } from '@Contexts/Listings/Application/Commands/DescribeListing/DescribeListingCommandEvent';
import { DescribeListingCommandHandler } from '@Contexts/Listings/Application/Commands/DescribeListing/DescribeListingCommandHandler';
import { DeclareAmenitiesCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareAmenities/DeclareAmenitiesCommandEvent';
import { DeclareAmenitiesCommandHandler } from '@Contexts/Listings/Application/Commands/DeclareAmenities/DeclareAmenitiesCommandHandler';
import { GetListingSettingsQueryHandler } from '@Contexts/Listings/Application/Queries/GetListingSettings/GetListingSettingsQueryHandler';
import { PostgresSettingProposals } from '@Contexts/Listings/Infrastructure/PostgresSettingProposals';
import { ProposeSettingCommandEvent } from '@Contexts/Listings/Application/Commands/ProposeSetting/ProposeSettingCommandEvent';
import { ProposeSettingCommandHandler } from '@Contexts/Listings/Application/Commands/ProposeSetting/ProposeSettingCommandHandler';
import { AcceptSettingProposalCommandEvent } from '@Contexts/Listings/Application/Commands/AcceptSettingProposal/AcceptSettingProposalCommandEvent';
import { AcceptSettingProposalCommandHandler } from '@Contexts/Listings/Application/Commands/AcceptSettingProposal/AcceptSettingProposalCommandHandler';
import { MergeSettingProposalCommandEvent } from '@Contexts/Listings/Application/Commands/MergeSettingProposal/MergeSettingProposalCommandEvent';
import { MergeSettingProposalCommandHandler } from '@Contexts/Listings/Application/Commands/MergeSettingProposal/MergeSettingProposalCommandHandler';
import { RefuseSettingProposalCommandEvent } from '@Contexts/Listings/Application/Commands/RefuseSettingProposal/RefuseSettingProposalCommandEvent';
import { RefuseSettingProposalCommandHandler } from '@Contexts/Listings/Application/Commands/RefuseSettingProposal/RefuseSettingProposalCommandHandler';
import { ListSettingProposalsQueryHandler } from '@Contexts/Listings/Application/Queries/ListSettingProposals/ListSettingProposalsQueryHandler';
import { SettingProposedHandler } from '@Contexts/Listings/Application/Events/SettingProposedHandler';
import { SettingProposalDecisionHandler } from '@Contexts/Listings/Application/Events/SettingProposalDecisionHandler';
import { ProposedSettingSettledHandler } from '@Contexts/Listings/Application/Events/ProposedSettingSettledHandler';
import {
  SettingProposalAcceptedEvent,
  SettingProposalMergedEvent,
  SettingProposalRefusedEvent,
} from '@Contexts/Listings/Domain/SettingProposal/SettingProposalEvents';
import { DeclareSettingsCommandEvent } from '@Contexts/Listings/Application/Commands/DeclareSettings/DeclareSettingsCommandEvent';
import { DeclareSettingsCommandHandler } from '@Contexts/Listings/Application/Commands/DeclareSettings/DeclareSettingsCommandHandler';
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
import { SetFreeHostingCommandEvent } from '@Contexts/Listings/Application/Commands/SetFreeHosting/SetFreeHostingCommandEvent';
import { SetFreeHostingCommandHandler } from '@Contexts/Listings/Application/Commands/SetFreeHosting/SetFreeHostingCommandHandler';
import { SetEventVenueCommandEvent } from '@Contexts/Listings/Application/Commands/SetEventVenue/SetEventVenueCommandEvent';
import { SetEventVenueCommandHandler } from '@Contexts/Listings/Application/Commands/SetEventVenue/SetEventVenueCommandHandler';
import { GetEventTypesQueryHandler } from '@Contexts/Listings/Application/Queries/GetEventTypes/GetEventTypesQueryHandler';
import { SetListingVisibilityCommandEvent } from '@Contexts/Listings/Application/Commands/SetListingVisibility/SetListingVisibilityCommandEvent';
import { SetListingVisibilityCommandHandler } from '@Contexts/Listings/Application/Commands/SetListingVisibility/SetListingVisibilityCommandHandler';
import { LocateListingCommandEvent } from '@Contexts/Listings/Application/Commands/LocateListing/LocateListingCommandEvent';
import { LocateListingCommandHandler } from '@Contexts/Listings/Application/Commands/LocateListing/LocateListingCommandHandler';
import { SetListingTimeZoneCommandEvent } from '@Contexts/Listings/Application/Commands/SetListingTimeZone/SetListingTimeZoneCommandEvent';
import { SetListingTimeZoneCommandHandler } from '@Contexts/Listings/Application/Commands/SetListingTimeZone/SetListingTimeZoneCommandHandler';
import { SetArrivalInstructionsCommandEvent } from '@Contexts/Listings/Application/Commands/SetArrivalInstructions/SetArrivalInstructionsCommandEvent';
import { SetArrivalInstructionsCommandHandler } from '@Contexts/Listings/Application/Commands/SetArrivalInstructions/SetArrivalInstructionsCommandHandler';
import { SetLocalTipsCommandEvent } from '@Contexts/Listings/Application/Commands/SetLocalTips/SetLocalTipsCommandEvent';
import { SetLocalTipsCommandHandler } from '@Contexts/Listings/Application/Commands/SetLocalTips/SetLocalTipsCommandHandler';
import { SetListingCountryCommandEvent } from '@Contexts/Listings/Application/Commands/SetListingCountry/SetListingCountryCommandEvent';
import { SetListingCountryCommandHandler } from '@Contexts/Listings/Application/Commands/SetListingCountry/SetListingCountryCommandHandler';
import { TranslateListingCommandEvent } from '@Contexts/Listings/Application/Commands/TranslateListing/TranslateListingCommandEvent';
import { TranslateListingCommandHandler } from '@Contexts/Listings/Application/Commands/TranslateListing/TranslateListingCommandHandler';
import { SetListingDefaultLanguageCommandEvent } from '@Contexts/Listings/Application/Commands/SetListingDefaultLanguage/SetListingDefaultLanguageCommandEvent';
import { SetListingDefaultLanguageCommandHandler } from '@Contexts/Listings/Application/Commands/SetListingDefaultLanguage/SetListingDefaultLanguageCommandHandler';
import { SetListingCurrencyCommandEvent } from '@Contexts/Listings/Application/Commands/SetListingCurrency/SetListingCurrencyCommandEvent';
import { SetListingCurrencyCommandHandler } from '@Contexts/Listings/Application/Commands/SetListingCurrency/SetListingCurrencyCommandHandler';
import { IListingCommitments } from '@Contexts/Listings/Application/Ports/IListingCommitments';
import { IFollowedCalendars } from '@Contexts/Listings/Application/Ports/IFollowedCalendars';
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
import { BoundariesTimeZoneLocator } from '@Contexts/Listings/Infrastructure/BoundariesTimeZoneLocator';
import { PostgresListings } from '@Contexts/Listings/Infrastructure/PostgresListings';
import { AccountClosedIntegrationEventHandler } from '@Contexts/Listings/Application/Events/AccountClosedIntegrationEventHandler';
import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';
import {
  ReportReversedIntegrationEvent,
  ReportUpheldIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';
import { ReinstateListingCommandEvent } from '@Contexts/Listings/Application/Commands/ReinstateListing/ReinstateListingCommandEvent';
import { VerifyListingCommandEvent } from '@Contexts/Listings/Application/Commands/VerifyListing/VerifyListingCommandEvent';
import { VerifyListingCommandHandler } from '@Contexts/Listings/Application/Commands/VerifyListing/VerifyListingCommandHandler';
import { ListingVerifiedHandler } from '@Contexts/Listings/Application/Events/ListingVerifiedHandler';
import { ReinstateListingCommandHandler } from '@Contexts/Listings/Application/Commands/ReinstateListing/ReinstateListingCommandHandler';
import { ReportUpheldIntegrationEventHandler } from '@Contexts/Listings/Application/Events/ReportUpheldIntegrationEventHandler';
import { ReportReversedIntegrationEventHandler } from '@Contexts/Listings/Application/Events/ReportReversedIntegrationEventHandler';
import { ListingReinstatedToldHandler } from '@Contexts/Listings/Application/Events/ListingReinstatedToldHandler';
import { IAdministrators } from '@Contexts/Listings/Application/Ports/IAdministrators';
import { ICityRegistrations } from '@Contexts/Listings/Application/Ports/ICityRegistrations';
import { ICityTouristTaxes } from '@Contexts/Listings/Application/Ports/ICityTouristTaxes';
import { ListingReinstatedHandler } from '@Contexts/Listings/Application/Events/ListingReinstatedHandler';
import {
  ListingPhotoRemovedEvent,
  ListingReinstatedEvent,
  ListingVerificationRefusedEvent,
  SettingProposedEvent,
  ProposedSettingSettledEvent,
  ListingVerifiedEvent,
} from '@Contexts/Listings/Domain/Listing/ListingEvents';
import { SendVerificationDocumentCommandEvent } from '@Contexts/Listings/Application/Commands/SendVerificationDocument/SendVerificationDocumentCommandEvent';
import { SendVerificationDocumentCommandHandler } from '@Contexts/Listings/Application/Commands/SendVerificationDocument/SendVerificationDocumentCommandHandler';
import { RequestListingVerificationCommandEvent } from '@Contexts/Listings/Application/Commands/RequestListingVerification/RequestListingVerificationCommandEvent';
import { RequestListingVerificationCommandHandler } from '@Contexts/Listings/Application/Commands/RequestListingVerification/RequestListingVerificationCommandHandler';
import { RefuseListingVerificationCommandEvent } from '@Contexts/Listings/Application/Commands/RefuseListingVerification/RefuseListingVerificationCommandEvent';
import { RefuseListingVerificationCommandHandler } from '@Contexts/Listings/Application/Commands/RefuseListingVerification/RefuseListingVerificationCommandHandler';
import { ListingVerificationRefusedHandler } from '@Contexts/Listings/Application/Events/ListingVerificationRefusedHandler';
import {
  GetListingHistoryQueryHandler,
  ListingHistorySources,
} from '@Contexts/Listings/Application/Queries/GetListingHistory/GetListingHistoryQueryHandler';
import { GetListingVerificationQueryHandler } from '@Contexts/Listings/Application/Queries/GetListingVerification/GetListingVerificationQueryHandler';
import { GetListingToModerateQueryHandler } from '@Contexts/Listings/Application/Queries/GetListingToModerate/GetListingToModerateQueryHandler';
import { ListVerificationRequestsQueryHandler } from '@Contexts/Listings/Application/Queries/ListVerificationRequests/ListVerificationRequestsQueryHandler';
import { GetVerificationDocumentQueryHandler } from '@Contexts/Listings/Application/Queries/GetVerificationDocument/GetVerificationDocumentQueryHandler';
import { PostgresVerificationDocumentFiles } from '@Contexts/Listings/Infrastructure/PostgresVerificationDocumentFiles';
import { AddListingPhotoCommandEvent } from '@Contexts/Listings/Application/Commands/AddListingPhoto/AddListingPhotoCommandEvent';
import { AddListingPhotoCommandHandler } from '@Contexts/Listings/Application/Commands/AddListingPhoto/AddListingPhotoCommandHandler';
import { OpenPhotoUploadLinkCommandEvent } from '@Contexts/Listings/Application/Commands/OpenPhotoUploadLink/OpenPhotoUploadLinkCommandEvent';
import { OpenPhotoUploadLinkCommandHandler } from '@Contexts/Listings/Application/Commands/OpenPhotoUploadLink/OpenPhotoUploadLinkCommandHandler';
import { ClosePhotoUploadLinkCommandEvent } from '@Contexts/Listings/Application/Commands/ClosePhotoUploadLink/ClosePhotoUploadLinkCommandEvent';
import { ClosePhotoUploadLinkCommandHandler } from '@Contexts/Listings/Application/Commands/ClosePhotoUploadLink/ClosePhotoUploadLinkCommandHandler';
import { AddListingPhotoByLinkCommandEvent } from '@Contexts/Listings/Application/Commands/AddListingPhotoByLink/AddListingPhotoByLinkCommandEvent';
import { AddListingPhotoByLinkCommandHandler } from '@Contexts/Listings/Application/Commands/AddListingPhotoByLink/AddListingPhotoByLinkCommandHandler';
import { GetPhotoUploadLinkQueryHandler } from '@Contexts/Listings/Application/Queries/GetPhotoUploadLink/GetPhotoUploadLinkQueryHandler';
import { ImportListingPhotosCommandEvent } from '@Contexts/Listings/Application/Commands/ImportListingPhotos/ImportListingPhotosCommandEvent';
import { ImportListingPhotosCommandHandler } from '@Contexts/Listings/Application/Commands/ImportListingPhotos/ImportListingPhotosCommandHandler';
import { SharpPhotoNormaliser } from '@Contexts/Listings/Infrastructure/SharpPhotoNormaliser';
import { PostgresListingPhotoRewrites } from '@Contexts/Listings/Infrastructure/PostgresListingPhotoRewrites';
import { RandomPhotoUploadSecrets } from '@Contexts/Listings/Infrastructure/RandomPhotoUploadSecrets';
import { AddListingPhotoFromUrlCommandEvent } from '@Contexts/Listings/Application/Commands/AddListingPhotoFromUrl/AddListingPhotoFromUrlCommandEvent';
import { AddListingPhotoFromUrlCommandHandler } from '@Contexts/Listings/Application/Commands/AddListingPhotoFromUrl/AddListingPhotoFromUrlCommandHandler';
import { ReorderListingPhotosCommandEvent } from '@Contexts/Listings/Application/Commands/ReorderListingPhotos/ReorderListingPhotosCommandEvent';
import { ReorderListingPhotosCommandHandler } from '@Contexts/Listings/Application/Commands/ReorderListingPhotos/ReorderListingPhotosCommandHandler';
import { RemoveListingPhotoCommandEvent } from '@Contexts/Listings/Application/Commands/RemoveListingPhoto/RemoveListingPhotoCommandEvent';
import { RemoveListingPhotoCommandHandler } from '@Contexts/Listings/Application/Commands/RemoveListingPhoto/RemoveListingPhotoCommandHandler';
import { RewriteListingPhotosCommandEvent } from '@Contexts/Listings/Application/Commands/RewriteListingPhotos/RewriteListingPhotosCommandEvent';
import { RewriteListingPhotosCommandHandler } from '@Contexts/Listings/Application/Commands/RewriteListingPhotos/RewriteListingPhotosCommandHandler';
import { ListingPhotoRemovedHandler } from '@Contexts/Listings/Application/Events/ListingPhotoRemovedHandler';
import { IListingPhotoFiles } from '@Contexts/Listings/Application/Ports/IListingPhotoFiles';
import { IPhotoFetcher } from '@Contexts/Listings/Application/Ports/IPhotoFetcher';
import { IAddressGeocoder } from '@Contexts/Listings/Application/Ports/IAddressGeocoder';
import { GetListingChecklistQueryHandler } from '@Contexts/Listings/Application/Queries/GetListingChecklist/GetListingChecklistQueryHandler';
import { EstablishmentLocatedIntegrationEventHandler } from '@Contexts/Listings/Application/Events/EstablishmentLocatedIntegrationEventHandler';
import { RoomTypeDescribedIntegrationEventHandler } from '@Contexts/Listings/Application/Events/RoomTypeDescribedIntegrationEventHandler';
import { RoomTypeTranslatedIntegrationEventHandler } from '@Contexts/Listings/Application/Events/RoomTypeTranslatedIntegrationEventHandler';
import { UnitsAddedIntegrationEventHandler } from '@Contexts/Listings/Application/Events/UnitsAddedIntegrationEventHandler';
import { UnitAttachedIntegrationEventHandler } from '@Contexts/Listings/Application/Events/UnitAttachedIntegrationEventHandler';
import { UnitDetachedIntegrationEventHandler } from '@Contexts/Listings/Application/Events/UnitDetachedIntegrationEventHandler';
import {
  EstablishmentLocatedIntegrationEvent,
  RoomTypeDescribedIntegrationEvent,
  RoomTypeTranslatedIntegrationEvent,
  UnitAttachedIntegrationEvent,
  UnitDetachedIntegrationEvent,
  UnitsAddedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';
import { ApprovalGrantedIntegrationEventHandler } from '@Contexts/Listings/Application/Events/ApprovalGrantedIntegrationEventHandler';
import { ApprovalGrantedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ApprovalIntegrationEvents';
import { OpenHostPageCommandEvent } from '@Contexts/Listings/Application/Commands/OpenHostPage/OpenHostPageCommandEvent';
import { OpenHostPageCommandHandler } from '@Contexts/Listings/Application/Commands/OpenHostPage/OpenHostPageCommandHandler';
import { RenameHostPageCommandEvent } from '@Contexts/Listings/Application/Commands/RenameHostPage/RenameHostPageCommandEvent';
import { RenameHostPageCommandHandler } from '@Contexts/Listings/Application/Commands/RenameHostPage/RenameHostPageCommandHandler';
import { PickHostPageListingsCommandEvent } from '@Contexts/Listings/Application/Commands/PickHostPageListings/PickHostPageListingsCommandEvent';
import { PickHostPageListingsCommandHandler } from '@Contexts/Listings/Application/Commands/PickHostPageListings/PickHostPageListingsCommandHandler';
import { GetHostPageQueryHandler } from '@Contexts/Listings/Application/Queries/GetHostPage/GetHostPageQueryHandler';
import { GetMyHostPagesQueryHandler } from '@Contexts/Listings/Application/Queries/GetMyHostPages/GetMyHostPagesQueryHandler';
import { PostgresHostPages } from '@Contexts/Listings/Infrastructure/PostgresHostPages';
import { PostgresHostPageQueries } from '@Contexts/Listings/Infrastructure/PostgresHostPageQueries';

/**
 * The Listings context, wired to the database the application keeps its state in. `hosts` answers whether
 * an account is a host: the composition root gives the adapter over Accounts' read model (ADR 3). `collaborators`
 * answers whether an account owns an organisation, for a move into it (ADR 26). `pricing` answers the discounts and the
 * extra guest fee a listing shows, from Pricing (ADR 45). `ratings` answers a listing's rating, from Reviews' published reviews as of
 * `clock`'s day (ADR 61). `administrators` answers whether an account is an administrator, who alone reinstates a listing, verifies it or refuses its verification request (ADR 3); the verification documents' bytes are kept apart in `PostgresVerificationDocumentFiles`, written and deleted in the handlers' transactions (feature 106). `commitments` answers whether a listing has a booking or a quote still valid, from Booking, before its currency changes (ADR 86). `photoFiles` is the object store the photos' bytes are kept in — the bucket, the local stand-in, or the one that refuses `PhotosNotConfigured` — and `photoFetcher` answers what an address holds for the assistant's way in; both come from the composition root (feature listing-photos, ADR 108). Hotels' units (ADR 109) are drafted, published and kept out of the search on its word, through the same `cityRegistrations` and `termsAcceptances` a host's publication asks. `approvals` uses and gives back the person's approval a publication or an archival runs on, when an agent asks for one (ADR 100), and an administrator's approval of a decision on a verification request or a reinstatement (ADR 117). `geocoder` places a listing from its address, when its host gives one rather than the coordinates; the time zone of the place is read from the zones' boundaries, with no outside system (`BoundariesTimeZoneLocator`). `site` is the front end's address, under which the checklist of a listing's journey names the pages a host acts on, and a verification request names the administrators' page where its documents are read (ADR 117). `followedCalendars` answers whether a listing follows outside calendars, from Booking, for the checklist's advice to take bookings on request (the calendar-sync-health storm). `history` reads, each from the context that keeps it, what a listing's history tells besides its own facts: its bookings, reviews, claims, reports and the names of the people in it (ADR 167). It returns the module and the read model, which the composition root gives to Booking's search (ADR 4).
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
  photoFiles: IListingPhotoFiles,
  photoFetcher: IPhotoFetcher,
  approvals: IApprovals,
  geocoder: IAddressGeocoder,
  site: string,
  followedCalendars: IFollowedCalendars,
  history: ListingHistorySources,
): { module: Module; listingQueries: IListingQueries } {
  const listings = new PostgresListings(database, clock);
  const zones = new BoundariesTimeZoneLocator();
  const listingQueries = new PostgresListingQueries(database);
  const settingProposals = new PostgresSettingProposals(database);
  const favourites = new PostgresFavourites(database);
  const favouriteQueries = new PostgresFavouriteQueries(database);
  const verificationDocumentFiles = new PostgresVerificationDocumentFiles(database);
  // A host's page, the direct channel (the direct-channel storm).
  const hostPages = new PostgresHostPages(database);
  const hostPageQueries = new PostgresHostPageQueries(database);
  // Every photo kept, whichever way it came, is decoded, turned upright and written again with no metadata (ADR 157).
  const photoNormaliser = new SharpPhotoNormaliser();
  // The photos kept before that, written again once each by the jobs, a few at a time (ADR 160).
  const photoRewrites = new PostgresListingPhotoRewrites(database);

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
      { event: SetFreeHostingCommandEvent, handlers: [new SetFreeHostingCommandHandler(listings, collaborators)] },
      { event: SetEventVenueCommandEvent, handlers: [new SetEventVenueCommandHandler(listings, collaborators)] },
      {
        event: SetListingVisibilityCommandEvent,
        handlers: [new SetListingVisibilityCommandHandler(listings, collaborators)],
      },
      { event: DeclareAmenitiesCommandEvent, handlers: [new DeclareAmenitiesCommandHandler(listings, collaborators)] },
      {
        event: DeclareSettingsCommandEvent,
        handlers: [new DeclareSettingsCommandHandler(listings, collaborators, settingProposals)],
      },
      {
        event: ProposeSettingCommandEvent,
        handlers: [new ProposeSettingCommandHandler(listings, collaborators, settingProposals, clock)],
      },
      {
        event: AcceptSettingProposalCommandEvent,
        handlers: [new AcceptSettingProposalCommandHandler(settingProposals, administrators, clock, approvals)],
      },
      {
        event: MergeSettingProposalCommandEvent,
        handlers: [new MergeSettingProposalCommandHandler(settingProposals, administrators, clock, approvals)],
      },
      {
        event: RefuseSettingProposalCommandEvent,
        handlers: [new RefuseSettingProposalCommandHandler(settingProposals, administrators, clock, approvals)],
      },
      {
        event: DeclareHouseRulesCommandEvent,
        handlers: [new DeclareHouseRulesCommandHandler(listings, collaborators)],
      },
      {
        event: LocateListingCommandEvent,
        handlers: [new LocateListingCommandHandler(listings, collaborators, geocoder, zones)],
      },
      {
        event: SetListingCountryCommandEvent,
        handlers: [new SetListingCountryCommandHandler(listings, collaborators)],
      },
      {
        event: SetListingTimeZoneCommandEvent,
        handlers: [new SetListingTimeZoneCommandHandler(listings, collaborators)],
      },
      {
        event: SetArrivalInstructionsCommandEvent,
        handlers: [new SetArrivalInstructionsCommandHandler(listings, collaborators)],
      },
      {
        event: SetLocalTipsCommandEvent,
        handlers: [new SetLocalTipsCommandHandler(listings, collaborators)],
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
      {
        event: FavouriteListingCommandEvent,
        handlers: [new FavouriteListingCommandHandler(listings, favourites, clock)],
      },
      { event: UnfavouriteListingCommandEvent, handlers: [new UnfavouriteListingCommandHandler(favourites)] },
      {
        event: ReinstateListingCommandEvent,
        handlers: [new ReinstateListingCommandHandler(listings, administrators, approvals, clock)],
      },
      {
        event: VerifyListingCommandEvent,
        handlers: [
          new VerifyListingCommandHandler(listings, administrators, verificationDocumentFiles, clock, approvals),
        ],
      },
      {
        event: SendVerificationDocumentCommandEvent,
        handlers: [
          new SendVerificationDocumentCommandHandler(listings, collaborators, verificationDocumentFiles, clock),
        ],
      },
      {
        event: RequestListingVerificationCommandEvent,
        handlers: [new RequestListingVerificationCommandHandler(listings, collaborators, clock)],
      },
      {
        event: RefuseListingVerificationCommandEvent,
        handlers: [
          new RefuseListingVerificationCommandHandler(
            listings,
            administrators,
            verificationDocumentFiles,
            clock,
            approvals,
          ),
        ],
      },
      {
        event: AddListingPhotoCommandEvent,
        handlers: [new AddListingPhotoCommandHandler(listings, collaborators, photoFiles, photoNormaliser, clock)],
      },
      {
        event: OpenPhotoUploadLinkCommandEvent,
        handlers: [
          new OpenPhotoUploadLinkCommandHandler(listings, collaborators, new RandomPhotoUploadSecrets(), clock, site),
        ],
      },
      {
        event: ClosePhotoUploadLinkCommandEvent,
        handlers: [new ClosePhotoUploadLinkCommandHandler(listings, collaborators)],
      },
      {
        event: AddListingPhotoByLinkCommandEvent,
        handlers: [new AddListingPhotoByLinkCommandHandler(listings, photoFiles, photoNormaliser, clock)],
      },
      {
        event: AddListingPhotoFromUrlCommandEvent,
        handlers: [
          new AddListingPhotoFromUrlCommandHandler(
            listings,
            collaborators,
            photoFiles,
            photoFetcher,
            photoNormaliser,
            clock,
            site,
          ),
        ],
      },
      {
        event: ImportListingPhotosCommandEvent,
        handlers: [
          new ImportListingPhotosCommandHandler(
            listings,
            collaborators,
            photoFiles,
            photoFetcher,
            photoNormaliser,
            clock,
            site,
          ),
        ],
      },
      {
        event: ReorderListingPhotosCommandEvent,
        handlers: [new ReorderListingPhotosCommandHandler(listings, collaborators)],
      },
      {
        event: RemoveListingPhotoCommandEvent,
        handlers: [new RemoveListingPhotoCommandHandler(listings, collaborators)],
      },
      {
        event: RewriteListingPhotosCommandEvent,
        handlers: [new RewriteListingPhotosCommandHandler(photoRewrites, photoFiles, photoNormaliser, clock)],
      },
      { event: OpenHostPageCommandEvent, handlers: [new OpenHostPageCommandHandler(hostPages, collaborators)] },
      { event: RenameHostPageCommandEvent, handlers: [new RenameHostPageCommandHandler(hostPages, collaborators)] },
      {
        event: PickHostPageListingsCommandEvent,
        handlers: [new PickHostPageListingsCommandHandler(hostPages, listings, collaborators)],
      },
    ],
    queries: [
      new GetListingQueryHandler(listingQueries, collaborators, pricing, ratings, hosts, cityTouristTaxes, clock),
      new GetMyListingsQueryHandler(listingQueries, collaborators, pricing),
      new GetListingTranslationsQueryHandler(listingQueries, collaborators),
      new GetListingSettingsQueryHandler(settingProposals),
      new GetEventTypesQueryHandler(),
      new GetPhotoUploadLinkQueryHandler(listings, clock),
      new GetMyFavouritesQueryHandler(favouriteQueries),
      new GetListingVerificationQueryHandler(listingQueries, collaborators),
      new GetListingHistoryQueryHandler(listingQueries, collaborators, administrators, history),
      new ListVerificationRequestsQueryHandler(listingQueries, administrators, site),
      new GetListingToModerateQueryHandler(listingQueries, administrators, site),
      new GetVerificationDocumentQueryHandler(listingQueries, administrators),
      new GetListingChecklistQueryHandler(
        listingQueries,
        collaborators,
        hosts,
        cityRegistrations,
        termsAcceptances,
        cityTouristTaxes,
        clock,
        site,
        settingProposals,
        followedCalendars,
      ),
      new ListSettingProposalsQueryHandler(settingProposals, administrators),
      new GetHostPageQueryHandler(hostPageQueries, collaborators, hosts, ratings, clock),
      new GetMyHostPagesQueryHandler(hostPageQueries, collaborators),
    ],
    integrationEvents: [
      {
        event: ApprovalGrantedIntegrationEvent,
        handlers: [new ApprovalGrantedIntegrationEventHandler(approvals, clock)],
      },
      {
        event: AccountClosedIntegrationEvent,
        handlers: [new AccountClosedIntegrationEventHandler(listings, favourites)],
      },
      {
        event: ReportUpheldIntegrationEvent,
        handlers: [new ReportUpheldIntegrationEventHandler(listings)],
      },
      {
        event: ReportReversedIntegrationEvent,
        handlers: [new ReportReversedIntegrationEventHandler(listings)],
      },
      {
        event: UnitsAddedIntegrationEvent,
        handlers: [
          new UnitsAddedIntegrationEventHandler(listings, cityRegistrations, termsAcceptances, clock, zones, hosts),
        ],
      },
      { event: UnitAttachedIntegrationEvent, handlers: [new UnitAttachedIntegrationEventHandler(listings, zones)] },
      { event: UnitDetachedIntegrationEvent, handlers: [new UnitDetachedIntegrationEventHandler(listings)] },
      {
        event: EstablishmentLocatedIntegrationEvent,
        handlers: [new EstablishmentLocatedIntegrationEventHandler(listings, zones)],
      },
      {
        event: RoomTypeDescribedIntegrationEvent,
        handlers: [new RoomTypeDescribedIntegrationEventHandler(listings)],
      },
      {
        event: RoomTypeTranslatedIntegrationEvent,
        handlers: [new RoomTypeTranslatedIntegrationEventHandler(listings)],
      },
    ],
    domainEvents: [
      { event: ListingReinstatedEvent, handlers: [new ListingReinstatedHandler(), new ListingReinstatedToldHandler()] },
      { event: ListingVerifiedEvent, handlers: [new ListingVerifiedHandler()] },
      { event: ListingVerificationRefusedEvent, handlers: [new ListingVerificationRefusedHandler()] },
      { event: SettingProposedEvent, handlers: [new SettingProposedHandler(settingProposals, listings)] },
      {
        event: SettingProposalAcceptedEvent,
        handlers: [new SettingProposalDecisionHandler(settingProposals, listings, 'setting-proposal-accepted')],
      },
      {
        event: SettingProposalMergedEvent,
        handlers: [new SettingProposalDecisionHandler(settingProposals, listings, 'setting-proposal-merged')],
      },
      {
        event: SettingProposalRefusedEvent,
        handlers: [new SettingProposalDecisionHandler(settingProposals, listings, 'setting-proposal-refused')],
      },
      { event: ProposedSettingSettledEvent, handlers: [new ProposedSettingSettledHandler()] },
      { event: ListingPhotoRemovedEvent, handlers: [new ListingPhotoRemovedHandler(photoFiles)] },
    ],
  });
  return { module, listingQueries };
}
