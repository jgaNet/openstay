import { PostgresFeatureActivationQueries } from '@Contexts/Activations/Infrastructure/PostgresFeatureActivationQueries';
import { ActivationsTripFeatures } from '@Contexts/Trips/Infrastructure/ActivationsTripFeatures';
import { randomBytes } from 'node:crypto';

import { awaitOperation, ExecutionContext, Logger, OperationStatus, relayOutbox } from '@Architecture/Application';
import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';
import { PostgresDatabase, WriteLocks } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresOutbox } from '@Architecture/Infrastructure/Postgres/PostgresOutbox';
import { PostgresCommandStore } from '@Architecture/Infrastructure/Postgres/PostgresCommandStore';
import { DurableCommandBus } from '@Architecture/Infrastructure/EventBus/DurableCommandBus';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { trackerWiring } from '@Contexts/Tracker/module.local';
import { AccountsAdministrators as TrackerAccountsAdministrators } from '@Contexts/Tracker/Infrastructure/AccountsAdministrators';
import { CardFees } from '@Contexts/Pricing/Domain/CardFee/CardFees';
import { RegulationsPassThroughCountries } from '@Contexts/Pricing/Infrastructure/RegulationsPassThroughCountries';
import { CityTouristTax } from '@Contexts/Pricing/Domain/CityTouristTax/CityTouristTax';
import { RegulationsCityTouristTaxes } from '@Contexts/Pricing/Infrastructure/RegulationsCityTouristTaxes';
import { PaymentsFeeSchedule } from '@Contexts/Pricing/Infrastructure/PaymentsFeeSchedule';
import { ProviderFeeSchedule } from '@Contexts/Payments/Infrastructure/ProviderFeeSchedule';
import { feePassThroughRoutes } from '@Contexts/Regulations/Presentation/API/REST/Routes/fee-pass-through.routes';
import { regulationsWiring } from '@Contexts/Regulations/module.local';
import { RegulationsCityRegistrations } from '@Contexts/Listings/Infrastructure/RegulationsCityRegistrations';
import { RegulationsCityTouristTaxes as RegulationsListingsCityTouristTaxes } from '@Contexts/Listings/Infrastructure/RegulationsCityTouristTaxes';
import { AccountsAdministrators as RegulationsAccountsAdministrators } from '@Contexts/Regulations/Infrastructure/AccountsAdministrators';
import { regulationsRoutes } from '@Contexts/Regulations/Presentation/API/REST/Routes/regulations.routes';
import { accountsWiring } from '@Contexts/Accounts/module.local';
import { accountLinkRoutes } from '@Contexts/Accounts/Presentation/API/REST/Routes/account-links.routes';
import { agentAccessRoutes } from '@Contexts/Accounts/Presentation/API/REST/Routes/agent-accesses.routes';
import { approvalRoutes } from '@Contexts/Accounts/Presentation/API/REST/Routes/approvals.routes';
import { PostgresApprovalUses } from '@Contexts/Accounts/Infrastructure/PostgresApprovalUses';
import { AccountsApprovals as BookingAccountsApprovals } from '@Contexts/Booking/Infrastructure/AccountsApprovals';
import { AccountsApprovals as ListingsAccountsApprovals } from '@Contexts/Listings/Infrastructure/AccountsApprovals';
import { AccountsApprovals as PaymentsAccountsApprovals } from '@Contexts/Payments/Infrastructure/AccountsApprovals';
import { AccountsPasswordConfirmations } from '@Contexts/Payments/Infrastructure/AccountsPasswordConfirmations';
import { ScryptPasswordHasher } from '@Contexts/Accounts/Infrastructure/ScryptPasswordHasher';
import { IProviderGrants } from '@Contexts/Accounts/Application/Ports/IProviderGrants';
import { Auth0ProviderGrants } from '@Contexts/Accounts/Infrastructure/Auth0ProviderGrants';
import { NoProviderGrants } from '@Contexts/Accounts/Infrastructure/NoProviderGrants';
import { IDelegatedTokens } from '@Contexts/Accounts/Application/Ports/IDelegatedTokens';
import { JwksDelegatedTokens } from '@Contexts/Accounts/Infrastructure/JwksDelegatedTokens';
import { NoDelegatedTokens } from '@Contexts/Accounts/Infrastructure/NoDelegatedTokens';
import { EachDelegatedTokens, AkosteDelegatedTokens } from '@Contexts/Accounts/Infrastructure/AkosteDelegatedTokens';
import { serveAuthorizationServer } from '@Bootstrap/OAuth/authorizationServer';
import { PostgresOAuthStore } from '@Bootstrap/OAuth/PostgresOAuthStore';
import { publicHalf, signingKeysOf } from '@Bootstrap/OAuth/signingKeys';
import { PostgresMcpClientViews } from '@Bootstrap/Mcp/PostgresMcpClientViews';
import { maskedMarking } from '@Contexts/Accounts/Application/Logging/maskEmail';
import { ProtectedResource } from '@Bootstrap/Fastify/protectedResource';
import { loadExposures } from '@Bootstrap/Mcp/exposure';
import { serveMcpOverHttp } from '@Bootstrap/Mcp/http';
import { PostgresAssistantJournal } from '@Bootstrap/Mcp/AssistantJournal';
import { photoAddresses, photoOriginsOf } from '@Bootstrap/Mcp/apps';
import { serveOpenAiAppsChallenge } from '@Bootstrap/Fastify/openaiAppsChallenge';
import { serveHealth } from '@Bootstrap/Fastify/health';
import { akosteCounts, Metrics } from '@Bootstrap/Fastify/metrics';
import { operations as mcpOperations } from '@Bootstrap/Mcp/operations';
import { listingsWiring } from '@Contexts/Listings/module.local';
import { PostgresListingQueries } from '@Contexts/Listings/Infrastructure/PostgresListingQueries';
import { AccountsAdministrators as ListingsAccountsAdministrators } from '@Contexts/Listings/Infrastructure/AccountsAdministrators';
import { bookingWiring } from '@Contexts/Booking/module.local';
import { CityNightCapsOfRegulations } from '@Contexts/Booking/Infrastructure/CityNightCapsOfRegulations';
import { CityTouristTaxesOfRegulations } from '@Contexts/Booking/Infrastructure/CityTouristTaxesOfRegulations';
import { AccountsAdministrators as ModerationAccountsAdministrators } from '@Contexts/Moderation/Infrastructure/AccountsAdministrators';
import { ListingsHosts as ModerationListingsHosts } from '@Contexts/Moderation/Infrastructure/ListingsHosts';
import { moderationWiring } from '@Contexts/Moderation/module.local';
import { activationsWiring } from '@Contexts/Activations/module.local';
import { AccountsAdministrators as ActivationsAccountsAdministrators } from '@Contexts/Activations/Infrastructure/AccountsAdministrators';
import { AccountsApprovals as ActivationsAccountsApprovals } from '@Contexts/Activations/Infrastructure/AccountsApprovals';
import { AccountsBeneficiaries as ActivationsAccountsBeneficiaries } from '@Contexts/Activations/Infrastructure/AccountsBeneficiaries';
import { ReservableFeatures } from '@Contexts/Activations/Domain/FeatureActivation/ReservableFeature';
import { featureRoutes } from '@Contexts/Activations/Presentation/API/REST/Routes/features.routes';
import { SweepFeatureReservationsCommandEvent } from '@Contexts/Activations/Application/Commands/SweepFeatureReservations/SweepFeatureReservationsCommandEvent';
import { AccountsApprovals as ModerationAccountsApprovals } from '@Contexts/Moderation/Infrastructure/AccountsApprovals';
import { AccountsApprovals as MessagingAccountsApprovals } from '@Contexts/Messaging/Infrastructure/AccountsApprovals';
import { backofficeWiring } from '@Contexts/Backoffice/module.local';
import { AccountsAdministrators as BackofficeAccountsAdministrators } from '@Contexts/Backoffice/Infrastructure/AccountsAdministrators';
import { auditRoutes } from '@Contexts/Backoffice/Presentation/API/REST/Routes/audit.routes';
import { dashboardRoutes } from '@Contexts/Backoffice/Presentation/API/REST/Routes/dashboard.routes';
import { BookingBookingCounts as BackofficeBookingCounts } from '@Contexts/Backoffice/Infrastructure/BookingBookingCounts';
import { PaymentsPaymentCounts as BackofficePaymentCounts } from '@Contexts/Backoffice/Infrastructure/PaymentsPaymentCounts';
import { ModerationReportCounts as BackofficeReportCounts } from '@Contexts/Backoffice/Infrastructure/ModerationReportCounts';
import { SupportSupportCounts as BackofficeSupportCounts } from '@Contexts/Backoffice/Infrastructure/SupportSupportCounts';
import { BookingHistoriesOfListings } from '@Contexts/Listings/Infrastructure/BookingHistoriesOfListings';
import { ReviewHistoryOfListings } from '@Contexts/Listings/Infrastructure/ReviewHistoryOfListings';
import { ClaimsOfListings } from '@Contexts/Listings/Infrastructure/ClaimsOfListings';
import { ReportsOfListings } from '@Contexts/Listings/Infrastructure/ReportsOfListings';
import { PeopleOfListings } from '@Contexts/Listings/Infrastructure/PeopleOfListings';
import { PostgresPassportQueries } from '@Contexts/Accounts/Infrastructure/PostgresPassportQueries';
import { PostgresReportQueries } from '@Contexts/Moderation/Infrastructure/PostgresReportQueries';
import { PostgresClaimQueries } from '@Contexts/Support/Infrastructure/PostgresClaimQueries';
import { PostgresTicketQueries } from '@Contexts/Support/Infrastructure/PostgresTicketQueries';
import { reviewsWiring } from '@Contexts/Reviews/module.local';
import { PaymentsClaimRefunds } from '@Contexts/Support/Infrastructure/PaymentsClaimRefunds';
import { PaymentsHeldDeposits } from '@Contexts/Support/Infrastructure/PaymentsHeldDeposits';
import { PostgresDepositQueries } from '@Contexts/Payments/Infrastructure/PostgresDeposits';
import { supportWiring } from '@Contexts/Support/module.local';
import { claimRoutes } from '@Contexts/Support/Presentation/API/REST/Routes/claims.routes';
import { ticketRoutes } from '@Contexts/Support/Presentation/API/REST/Routes/tickets.routes';
import { noticePreferenceRoutes } from '@Contexts/Notifications/Presentation/API/REST/Routes/notice-preferences.routes';
import { notificationRoutes } from '@Contexts/Notifications/Presentation/API/REST/Routes/notifications.routes';
import { pushSubscriptionRoutes } from '@Contexts/Notifications/Presentation/API/REST/Routes/push-subscriptions.routes';
import { BookingStays as SupportBookingStays } from '@Contexts/Support/Infrastructure/BookingStays';
import { AccountsAdministrators as SupportAccountsAdministrators } from '@Contexts/Support/Infrastructure/AccountsAdministrators';
import { ListingsHosts as ReviewsListingHosts } from '@Contexts/Reviews/Infrastructure/ListingsHosts';
import { AccountExists as ReviewsAccountExists } from '@Contexts/Reviews/Infrastructure/AccountExists';
import { PostgresStayReviewQueries } from '@Contexts/Reviews/Infrastructure/PostgresStayReviews';
import { RatingsOfListings as ListingsRatings } from '@Contexts/Listings/Infrastructure/RatingsOfListings';
import { RatingsOfListings as BookingRatings } from '@Contexts/Booking/Infrastructure/RatingsOfListings';
import { reviewRoutes } from '@Contexts/Reviews/Presentation/API/REST/Routes/reviews.routes';
import { BookingStayFacts } from '@Contexts/Booking/Infrastructure/BookingStayFacts';
import { BookingStays } from '@Contexts/Reviews/Infrastructure/BookingStays';
import { akosteClock } from '@SharedKernel/Application/Clock';
import { systemClock } from '@Architecture/Infrastructure/Clock/SystemClock';
import { HostResolver } from '@Architecture/Infrastructure/Http/GuardedFetch';
import { flagRoutes } from '@Contexts/Moderation/Presentation/API/REST/Routes/flags.routes';
import { reportRoutes } from '@Contexts/Moderation/Presentation/API/REST/Routes/reports.routes';
import { notificationsWiring } from '@Contexts/Notifications/module.local';
import { AccountsAdministrators as NotificationsAccountsAdministrators } from '@Contexts/Notifications/Infrastructure/AccountsAdministrators';
import { AccountsOrganisationManagers as NotificationsAccountsOrganisationManagers } from '@Contexts/Notifications/Infrastructure/AccountsOrganisationManagers';
import { AccountsRecipientLanguages } from '@Contexts/Notifications/Infrastructure/AccountsRecipientLanguages';
import { PostgresConversationQueries } from '@Contexts/Messaging/Infrastructure/PostgresConversationQueries';
import { PostgresTeamConversationQueries } from '@Contexts/Messaging/Infrastructure/PostgresTeamConversationQueries';
import { NotificationSubjects } from '@Contexts/Notifications/Infrastructure/NotificationSubjects';
import { AccountsRecipientAddresses } from '@Contexts/Notifications/Infrastructure/AccountsRecipientAddresses';
import { HttpNoticeService } from '@Contexts/Notifications/Infrastructure/HttpNoticeService';
import { Mailer, smtpMailer, SmtpNoticeService } from '@Contexts/Notifications/Infrastructure/SmtpNoticeService';
import { PushSender, WebPushNoticePush } from '@Contexts/Notifications/Infrastructure/WebPushNoticePush';
import { payoutPauseRoutes } from '@Contexts/Payments/Presentation/API/REST/Routes/payout-pause.routes';
import { paymentsWiring } from '@Contexts/Payments/module.local';
import { PostgresDonationPaymentQueries } from '@Contexts/Payments/Infrastructure/PostgresDonationPaymentQueries';
import { sustainabilityWiring } from '@Contexts/Sustainability/module.local';
import { BookingTravellerBookings } from '@Contexts/Sustainability/Infrastructure/BookingTravellerBookings';
import { PaymentsDonationPayments } from '@Contexts/Sustainability/Infrastructure/PaymentsDonationPayments';
import { donationRoutes } from '@Contexts/Sustainability/Presentation/API/REST/Routes/donations.routes';
import { transparencyRoutes } from '@Contexts/Sustainability/Presentation/API/REST/Routes/transparency.routes';
import { monthlyDonationRoutes } from '@Contexts/Sustainability/Presentation/API/REST/Routes/monthly-donations.routes';
import { BookingMonthlyBookings } from '@Contexts/Sustainability/Infrastructure/BookingMonthlyBookings';
import { PaymentsProviderFees } from '@Contexts/Sustainability/Infrastructure/PaymentsProviderFees';
import { AccountsAdministrators as SustainabilityAccountsAdministrators } from '@Contexts/Sustainability/Infrastructure/AccountsAdministrators';
import { ListingsActors } from '@Contexts/Payments/Infrastructure/ListingsActors';
import { BookingStayInvoiceLines } from '@Contexts/Payments/Infrastructure/BookingStayInvoiceLines';
import { BookingStayNights } from '@Contexts/Payments/Infrastructure/BookingStayNights';
import { BookingTotals } from '@Contexts/Payments/Infrastructure/BookingTotals';
import { ListingsCountries } from '@Contexts/Payments/Infrastructure/ListingsCountries';
import { ListingsVerification } from '@Contexts/Payments/Infrastructure/ListingsVerification';
import { PricingExchangeRates as PaymentsExchangeRates } from '@Contexts/Payments/Infrastructure/PricingExchangeRates';
import { AccountsHosts as PaymentsAccountsHosts } from '@Contexts/Payments/Infrastructure/AccountsHosts';
import { AccountsTestHosts } from '@Contexts/Payments/Infrastructure/AccountsTestHosts';
import { PostgresPaymentQueries } from '@Contexts/Payments/Infrastructure/PostgresPaymentQueries';
import { paymentRoutes } from '@Contexts/Payments/Presentation/API/REST/Routes/payments.routes';
import { PostgresProviderRequests } from '@Contexts/Payments/Infrastructure/PostgresProviderRequests';
import { providerRequestsRoutes } from '@Contexts/Payments/Presentation/API/REST/Routes/provider-requests.routes';
import { reconciliationRoutes } from '@Contexts/Payments/Presentation/API/REST/Routes/reconciliation.routes';
import { paymentCostsRoutes } from '@Contexts/Payments/Presentation/API/REST/Routes/payment-costs.routes';
import { hostsReportRoutes } from '@Contexts/Payments/Presentation/API/REST/Routes/hosts-report.routes';
import { AccountsAdministrators } from '@Contexts/Payments/Infrastructure/AccountsAdministrators';
import { PaymentsOfBookings } from '@Contexts/Booking/Infrastructure/PaymentsOfBookings';
import { HttpPaymentProvider } from '@Contexts/Payments/Infrastructure/HttpPaymentProvider';
import { NoPaymentProvider } from '@Contexts/Payments/Infrastructure/NoPaymentProvider';
import { HmacWebhookSignatures } from '@Contexts/Payments/Infrastructure/HmacWebhookSignatures';
import { SignedProviderWebhooks } from '@Contexts/Payments/Infrastructure/SignedProviderWebhooks';
import { StripeApi } from '@Contexts/Payments/Infrastructure/StripeApi';
import { StripePaymentProvider } from '@Contexts/Payments/Infrastructure/StripePaymentProvider';
import { StripeWebhooks } from '@Contexts/Payments/Infrastructure/StripeWebhooks';
import { bankDetailsRoutes } from '@Contexts/Payments/Presentation/API/REST/Routes/bank-details.routes';
import { payoutRoutes } from '@Contexts/Payments/Presentation/API/REST/Routes/payouts.routes';
import { cardCheckRoutes } from '@Contexts/Payments/Presentation/API/REST/Routes/card-check.routes';
import { depositRoutes } from '@Contexts/Payments/Presentation/API/REST/Routes/deposits.routes';
import { HoldDepositsCommandEvent } from '@Contexts/Payments/Application/Commands/HoldDeposits/HoldDepositsCommandEvent';
import { ReleaseDepositsCommandEvent } from '@Contexts/Payments/Application/Commands/ReleaseDeposits/ReleaseDepositsCommandEvent';
import { PostgresCardCheckQueries } from '@Contexts/Payments/Infrastructure/PostgresCardChecks';
import { PaymentsTravellerCards } from '@Contexts/Booking/Infrastructure/PaymentsTravellerCards';
import { receiptRoutes } from '@Contexts/Payments/Presentation/API/REST/Routes/receipts.routes';
import { invoiceRoutes } from '@Contexts/Payments/Presentation/API/REST/Routes/invoices.routes';
import { statementRoutes } from '@Contexts/Payments/Presentation/API/REST/Routes/statement.routes';
import { earningsRoutes } from '@Contexts/Payments/Presentation/API/REST/Routes/earnings.routes';
import { touristTaxRoutes } from '@Contexts/Payments/Presentation/API/REST/Routes/tourist-tax.routes';
import { webhookRoutes } from '@Contexts/Payments/Presentation/API/REST/Routes/webhooks.routes';
import { pricingWiring } from '@Contexts/Pricing/module.local';
import { AccountsAdministrators as PricingAccountsAdministrators } from '@Contexts/Pricing/Infrastructure/AccountsAdministrators';
import { PostgresExchangeRateQueries } from '@Contexts/Pricing/Infrastructure/PostgresExchangeRateQueries';
import { ratesRoutes } from '@Contexts/Pricing/Presentation/API/REST/Routes/rates.routes';
import { PricingExchangeRates } from '@Contexts/Booking/Infrastructure/PricingExchangeRates';
import { messagingWiring } from '@Contexts/Messaging/module.local';
import { distributionWiring } from '@Contexts/Distribution/module.local';
import { tripsWiring } from '@Contexts/Trips/module.local';
import { NoTripPictures } from '@Contexts/Trips/Infrastructure/NoTripPictures';
import { WikipediaTripPictures } from '@Contexts/Trips/Infrastructure/WikipediaTripPictures';
import { NoTripWeather } from '@Contexts/Trips/Infrastructure/NoTripWeather';
import { OpenMeteoTripWeather } from '@Contexts/Trips/Infrastructure/OpenMeteoTripWeather';
import { DataTourismeTripEvents } from '@Contexts/Trips/Infrastructure/DataTourismeTripEvents';
import { NoTripEvents } from '@Contexts/Trips/Infrastructure/NoTripEvents';
import { DataTourismeTripSights } from '@Contexts/Trips/Infrastructure/DataTourismeTripSights';
import { NoTripSights } from '@Contexts/Trips/Infrastructure/NoTripSights';
import { DataTourismeFiles } from '@Contexts/Trips/Infrastructure/DataTourismeFiles';
import { BookingTripBookings } from '@Contexts/Trips/Infrastructure/BookingTripBookings';
import { AccountsTripMembers } from '@Contexts/Trips/Infrastructure/AccountsTripMembers';
import { tripRoutes } from '@Contexts/Trips/Presentation/API/REST/Routes/trips.routes';
import { AccountsEstablishmentActors as DistributionAccountsActors } from '@Contexts/Distribution/Infrastructure/AccountsEstablishmentActors';
import { ChannexChannelManager } from '@Contexts/Distribution/Infrastructure/ChannexChannelManager';
import { ChannexChannelUpdates } from '@Contexts/Distribution/Infrastructure/ChannexChannelUpdates';
import { HotelsRoomTypes } from '@Contexts/Distribution/Infrastructure/HotelsRoomTypes';
import { NoChannelManager } from '@Contexts/Distribution/Infrastructure/NoChannelManager';
import {
  channelWebhookRoutes,
  distributionRoutes,
} from '@Contexts/Distribution/Presentation/API/REST/Routes/distribution.routes';
import { PostgresEstablishmentQueries } from '@Contexts/Hotels/Infrastructure/PostgresEstablishmentQueries';
import { hotelsWiring } from '@Contexts/Hotels/module.local';
import { AccountsEstablishmentActors } from '@Contexts/Hotels/Infrastructure/AccountsEstablishmentActors';
import { ListingsUnitListings } from '@Contexts/Hotels/Infrastructure/ListingsUnitListings';
import { AccountsExampleHosts } from '@Contexts/Hotels/Infrastructure/AccountsExampleHosts';
import { BookingUnitNights } from '@Contexts/Hotels/Infrastructure/BookingUnitNights';
import { hotelRoutes } from '@Contexts/Hotels/Presentation/API/REST/Routes/hotels.routes';
import { CalendarNightsOfListings } from '@Contexts/Booking/Infrastructure/CalendarNightsOfListings';
import { PostgresListingCalendars } from '@Contexts/Booking/Infrastructure/PostgresListingCalendars';
import { ListingsHosts as MessagingListingsHosts } from '@Contexts/Messaging/Infrastructure/ListingsHosts';
import { PaidBookings as MessagingPaidBookings } from '@Contexts/Messaging/Infrastructure/PaidBookings';
import { BookingsOfTravellers as MessagingBookingsOfTravellers } from '@Contexts/Messaging/Infrastructure/BookingsOfTravellers';
import { AccountsDirectory as MessagingAccountsDirectory } from '@Contexts/Messaging/Infrastructure/AccountsDirectory';
import { ListingsHostAccounts as MessagingListingsHostAccounts } from '@Contexts/Messaging/Infrastructure/ListingsHostAccounts';
import { BookingsTravellerAccounts as MessagingBookingsTravellerAccounts } from '@Contexts/Messaging/Infrastructure/BookingsTravellerAccounts';
import { conversationRoutes } from '@Contexts/Messaging/Presentation/API/REST/Routes/conversation.routes';
import { teamRoutes } from '@Contexts/Messaging/Presentation/API/REST/Routes/team.routes';
import { ListingsHosts } from '@Contexts/Pricing/Infrastructure/ListingsHosts';
import { PostgresListingPriceQueries } from '@Contexts/Pricing/Infrastructure/PostgresListingPriceQueries';
import { pricingRoutes } from '@Contexts/Pricing/Presentation/API/REST/Routes/pricing.routes';
import { PricingOfListings } from '@Contexts/Listings/Infrastructure/PricingOfListings';
import { BookingCommitments } from '@Contexts/Listings/Infrastructure/BookingCommitments';
import { BookingFollowedCalendars } from '@Contexts/Listings/Infrastructure/BookingFollowedCalendars';
import { PostgresOutsideCalendarQueries } from '@Contexts/Booking/Infrastructure/PostgresOutsideCalendarQueries';
import { PricingStayPrices } from '@Contexts/Booking/Infrastructure/PricingStayPrices';
import { PostgresPromotionCodeUses } from '@Contexts/Pricing/Infrastructure/PostgresPromotionCodeUses';
import { operationRoutes } from '@Contexts/Tracker/Presentation/API/REST/Routes';
import { accountRoutes } from '@Contexts/Accounts/Presentation/API/REST/Routes/accounts.routes';
import { SignInAttempts } from '@Contexts/Accounts/Presentation/SignInAttempts';
import { PostgresSignInFailures } from '@Contexts/Accounts/Infrastructure/PostgresSignInFailures';
import { actingRoutes } from '@Contexts/Accounts/Presentation/API/REST/Routes/acting.routes';
import { traderRoutes } from '@Contexts/Accounts/Presentation/API/REST/Routes/trader.routes';
import { passportRoutes } from '@Contexts/Accounts/Presentation/API/REST/Routes/passport.routes';
import { IEmailVerificationCodes } from '@Contexts/Accounts/Application/Ports/IEmailVerificationCodes';
import { RandomEmailVerificationCodes } from '@Contexts/Accounts/Infrastructure/RandomEmailVerificationCodes';
import { organisationRoutes } from '@Contexts/Accounts/Presentation/API/REST/Routes/organisations.routes';
import { BookingsOfTravellers } from '@Contexts/Accounts/Infrastructure/BookingsOfTravellers';
import { FavouritesOfTravellers } from '@Contexts/Accounts/Infrastructure/FavouritesOfTravellers';
import { ReceiptsOfTravellers } from '@Contexts/Accounts/Infrastructure/ReceiptsOfTravellers';
import { StaysOfAccounts } from '@Contexts/Accounts/Infrastructure/StaysOfAccounts';
import { StaysOfTravellers } from '@Contexts/Accounts/Infrastructure/StaysOfTravellers';
import { PlacesOfListings } from '@Contexts/Accounts/Infrastructure/PlacesOfListings';
import { AppreciationsOfStays } from '@Contexts/Accounts/Infrastructure/AppreciationsOfStays';
import { SettingNamesOfListings } from '@Contexts/Accounts/Infrastructure/SettingNamesOfListings';
import { PostgresBookingQueries } from '@Contexts/Booking/Infrastructure/PostgresBookingQueries';
import { PostgresQuoteQueries } from '@Contexts/Booking/Infrastructure/PostgresQuoteQueries';
import { PostgresHoldQueries } from '@Contexts/Booking/Infrastructure/PostgresHoldQueries';
import { PostgresFavouriteQueries } from '@Contexts/Listings/Infrastructure/PostgresFavouriteQueries';
import { PostgresReceiptQueries } from '@Contexts/Payments/Infrastructure/PostgresReceiptQueries';
import { ListingsOfOrganisations } from '@Contexts/Accounts/Infrastructure/ListingsOfOrganisations';
import { AccountsHosts } from '@Contexts/Listings/Infrastructure/AccountsHosts';
import { AccountsCollaborators } from '@Contexts/Listings/Infrastructure/AccountsCollaborators';
import { listingRoutes } from '@Contexts/Listings/Presentation/API/REST/Routes/listings.routes';
import { favouriteRoutes } from '@Contexts/Listings/Presentation/API/REST/Routes/favourites.routes';
import { hostPageRoutes } from '@Contexts/Listings/Presentation/API/REST/Routes/host-pages.routes';
import { ListingsTerms } from '@Contexts/Booking/Infrastructure/ListingsTerms';
import { searchRoutes } from '@Contexts/Booking/Presentation/API/REST/Routes/search.routes';
import { bookingRoutes } from '@Contexts/Booking/Presentation/API/REST/Routes/bookings.routes';
import { hostRoutes } from '@Contexts/Booking/Presentation/API/REST/Routes/hosts.routes';
import { calendarRoutes } from '@Contexts/Booking/Presentation/API/REST/Routes/calendar.routes';
import { calendarLinkRoutes } from '@Contexts/Booking/Presentation/API/REST/Routes/calendar-link.routes';
import { importedCalendarsRoutes } from '@Contexts/Booking/Presentation/API/REST/Routes/imported-calendars.routes';
import { outsideStaysRoutes } from '@Contexts/Booking/Presentation/API/REST/Routes/outside-stays.routes';
import { calendarConflictsRoutes } from '@Contexts/Booking/Presentation/API/REST/Routes/calendar-conflicts.routes';
import { SyncOutsideCalendarsCommandEvent } from '@Contexts/Booking/Application/Commands/SyncOutsideCalendars/SyncOutsideCalendarsCommandEvent';
import { RewriteListingPhotosCommandEvent } from '@Contexts/Listings/Application/Commands/RewriteListingPhotos/RewriteListingPhotosCommandEvent';
import { EraseOutsideGuestsCommandEvent } from '@Contexts/Booking/Application/Commands/EraseOutsideGuests/EraseOutsideGuestsCommandEvent';
import { holdRoutes } from '@Contexts/Booking/Presentation/API/REST/Routes/holds.routes';
import { quoteRoutes } from '@Contexts/Booking/Presentation/API/REST/Routes/quotes.routes';
import { AccountsHosts as BookingAccountsHosts } from '@Contexts/Booking/Infrastructure/AccountsHosts';
import { AccountsCollaborators as BookingAccountsCollaborators } from '@Contexts/Booking/Infrastructure/AccountsCollaborators';
import { AccountsOpenAccounts } from '@Contexts/Booking/Infrastructure/AccountsOpenAccounts';
import { AccountsTravellers } from '@Contexts/Booking/Infrastructure/AccountsTravellers';
import { AccountsTermsAcceptances as BookingAccountsTermsAcceptances } from '@Contexts/Booking/Infrastructure/AccountsTermsAcceptances';
import { AccountsTermsAcceptances as ListingsAccountsTermsAcceptances } from '@Contexts/Listings/Infrastructure/AccountsTermsAcceptances';
import { IListingPhotoFiles } from '@Contexts/Listings/Application/Ports/IListingPhotoFiles';
import { IPhotoFetcher } from '@Contexts/Listings/Application/Ports/IPhotoFetcher';
import { GoogleCloudStoragePhotoFiles } from '@Contexts/Listings/Infrastructure/GoogleCloudStoragePhotoFiles';
import { HttpNarrationVoice } from '@Contexts/Trips/Infrastructure/HttpNarrationVoice';
import { NoNarrationVoice } from '@Contexts/Trips/Infrastructure/NoNarrationVoice';
import { INarrationVoice } from '@Contexts/Trips/Application/Ports/INarrationVoice';
import { StoredNarrationSounds } from '@Contexts/Trips/Infrastructure/StoredNarrationSounds';
import { VoiceVisitGuidesCommandEvent } from '@Contexts/Trips/Application/Commands/VoiceVisitGuides/VoiceVisitGuidesCommandEvent';
import { RemindVisitsCommandEvent } from '@Contexts/Trips/Application/Commands/RemindVisits/RemindVisitsCommandEvent';
import { HttpPhotoFetcher } from '@Contexts/Listings/Infrastructure/HttpPhotoFetcher';
import { HttpOutsideCalendars } from '@Contexts/Booking/Infrastructure/HttpOutsideCalendars';
import { NoTravelTimes } from '@Contexts/Booking/Infrastructure/NoTravelTimes';
import { NoTripRoutes } from '@Contexts/Trips/Infrastructure/NoTripRoutes';
import { AccountsTripTesters } from '@Contexts/Trips/Infrastructure/AccountsTripTesters';
import { OpenRouteServiceTripRoutes } from '@Contexts/Trips/Infrastructure/OpenRouteServiceTripRoutes';
import {
  OPENROUTESERVICE_URL,
  OpenRouteServiceTravelTimes,
} from '@Contexts/Booking/Infrastructure/OpenRouteServiceTravelTimes';
import { timetableAt, TimetableTravelTimes } from '@Contexts/Booking/Infrastructure/TimetableTravelTimes';
import { TravelTimesByMode } from '@Contexts/Booking/Infrastructure/TravelTimesByMode';
import { ITravelTimes } from '@Contexts/Booking/Application/Ports/ITravelTimes';
import { BanAddressGeocoder } from '@Contexts/Listings/Infrastructure/BanAddressGeocoder';
import { IAddressGeocoder } from '@Contexts/Listings/Application/Ports/IAddressGeocoder';
import { NoListingPhotoFiles } from '@Contexts/Listings/Infrastructure/NoListingPhotoFiles';
import { PostgresListingPhotoFiles } from '@Contexts/Listings/Infrastructure/PostgresListingPhotoFiles';
import { localPhotoRoutes } from '@Bootstrap/Fastify/localPhotoRoutes';
import { AccountsContactDetails } from '@Contexts/Booking/Infrastructure/AccountsContactDetails';

import { ExpireBookingRequestsCommandEvent } from '@Contexts/Booking/Application/Commands/ExpireBookingRequests/ExpireBookingRequestsCommandEvent';
import { RecoverStalledApprovalsCommandEvent } from '@Contexts/Accounts/Application/Commands/RecoverStalledApprovals/RecoverStalledApprovalsCommandEvent';
import { MarkDemoAccountsCommandEvent } from '@Contexts/Accounts/Application/Commands/MarkDemoAccounts/MarkDemoAccountsCommandEvent';
import { MarkTesterAccountsCommandEvent } from '@Contexts/Accounts/Application/Commands/MarkTesterAccounts/MarkTesterAccountsCommandEvent';
import { WelcomeAccountsCommandEvent } from '@Contexts/Accounts/Application/Commands/WelcomeAccounts/WelcomeAccountsCommandEvent';
import { LapseUnpaidBookingsCommandEvent } from '@Contexts/Booking/Application/Commands/LapseUnpaidBookings/LapseUnpaidBookingsCommandEvent';
import { RemindPaymentsCommandEvent } from '@Contexts/Booking/Application/Commands/RemindPayments/RemindPaymentsCommandEvent';
import { SendArrivalInstructionsCommandEvent } from '@Contexts/Booking/Application/Commands/SendArrivalInstructions/SendArrivalInstructionsCommandEvent';
import { PresumeArrivalsCommandEvent } from '@Contexts/Booking/Application/Commands/PresumeArrivals/PresumeArrivalsCommandEvent';
import { RequestOwedPayoutsCommandEvent } from '@Contexts/Payments/Application/Commands/RequestOwedPayouts/RequestOwedPayoutsCommandEvent';
import { RequestOwedRefundsCommandEvent } from '@Contexts/Payments/Application/Commands/RequestOwedRefunds/RequestOwedRefundsCommandEvent';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { akosteRateLimits } from '@Bootstrap/Fastify/rateLimits';
import { PostgresRateLimits } from '@Bootstrap/Fastify/PostgresRateLimits';

/** How often the notices the outside service has not accepted are offered to it again (a retry comes within a second of a failure). */
const NOTICE_DELIVERY_MS = 1_000;

/**
 * `TRUST_PROXY` as Fastify takes it (ADR 158): a whole number is a hop count, anything else the addresses and CIDRs believed,
 * comma-separated; not set, or empty, believes none. `true` is refused: it would believe any address a client writes.
 */
export function trustProxyOf(value: string | undefined): number | string | undefined {
  const given = value?.trim();
  if (!given) return undefined;
  if (/^\d+$/.test(given)) return Number(given);
  if (given === 'true') throw new Error("TRUST_PROXY is a hop count or the proxies' addresses, never true");
  return given;
}

/**
 * The composition root an application starts from (ADR 27): every context is wired here to the one
 * database the application keeps its state in (docs/adr/0044-the-state-is-kept-in-postgresql.md), in the one `databaseUrl` names. The entry
 * point gives the URL `DATABASE_URL`; the tests give none, and get a database of their own on the test server.
 *
 * The Tracker is what a command's `202 { operationId }` is followed at, Accounts is who may sign in and be
 * read, and Listings is the places hosts let, which asks Accounts whether an account is a host (ADR 3).
 * Booking searches the listings, asking Listings for their terms through a port it owns (ADR 4), and keeps the
 * calendar of each listing, which its host blocks and frees (ADR 5). It asks Accounts whether the caller is a traveller,
 * through the port it owns (ADR 6), and gives quotes that expire after `QUOTE_TTL_SECONDS` (1800 when not set).
 * A booking at a listing in request mode waits for its host for `BOOKING_REQUEST_TTL_SECONDS` (86400 when not set), and a
 * sweep expires the requests nobody decided (docs/adr/0008-requests-hold-their-nights-until-decided.md).
 * A traveller's hold of nights runs for `HOLD_TTL_SECONDS` (900 when not set), and ends by itself with no sweep (ADR 23).
 * A confirmed booking owes its payment by `PAYMENT_TTL_SECONDS` (3600 when not set), a request its host accepts by
 * `ACCEPTED_PAYMENT_TTL_SECONDS` (86400 when not set, ADR 120), and a sweep lapses the ones not paid by then
 * (docs/adr/0034-an-unpaid-booking-lapses-and-a-late-payment-is-refunded.md). Its traveller is reminded once `PAYMENT_REMINDER_SECONDS`
 * (900 when not set) before the deadline (the payment-deadline storm). The work nobody asks for runs every `JOBS_INTERVAL_SECONDS` (60 when not set).
 * ADMIN_EMAILS names the administrators, a comma-separated list of emails; Accounts decides who they are, and Payments reconciles
 * the provider's transactions with the ledger for them alone (docs/adr/0041).
 * DEMO_EMAILS names the demo accounts, a comma-separated list of emails: at each start, once the tables exist and the outbox is
 * relayed, Accounts marks each one that is a host and not a demo account yet, so every listing of the host is an example. An account
 * that signs up afterwards is marked at the next start; an email removed from the list does not unmark its account (an administrator
 * does); an email that names no account, or an account closed or no host's, is skipped with a log line and never stops the start.
 * TESTER_EMAILS names the test accounts (ADR 212) the same way, a traveller's or a host's: a test host's listings are found, read and
 * booked by test accounts only, a test account books nothing else, and no card pays a test listing.
 * The payment provider is Stripe Connect when `STRIPE_SECRET_KEY` is set (docs/brief.md §4.7, ADR 31): its webhooks are signed with
 * `STRIPE_WEBHOOK_SECRET` (the platform endpoint's and the Connect endpoint's secrets, comma-separated), Checkout sends the
 * traveller back to `STRIPE_CHECKOUT_RETURN_URL` (`<first web origin>/bookings/{reference}` when not set) and onboarding a host to
 * `STRIPE_ONBOARDING_RETURN_URL` (`<first web origin>/host/payouts/`, the Payouts page); the Payouts page loads Stripe's embedded components
 * with `STRIPE_PUBLISHABLE_KEY`, and sends the host to the onboarding link without it; a card's fee is `STRIPE_FEE_PERCENT` % (1.5) plus `STRIPE_FEE_FIXED` minor
 * units (25). Otherwise it is the provider at `PAYMENT_PROVIDER_URL`, signed with `PAYMENT_WEBHOOK_SECRET`, or none.
 * A code to verify an email stays valid for `EMAIL_CODE_TTL_SECONDS` (900 when not set), and Accounts makes the code from the
 * randomness the root gives: six digits, kept by the account until it is spent (request 76).
 * The photos of the listings are kept in a bucket of Google Cloud Storage (feature listing-photos, ADR 108), named by
 * `GCS_PHOTOS_BUCKET`, written with the service account `GCS_SERVICE_ACCOUNT_EMAIL` and its private key `GCS_SERVICE_ACCOUNT_KEY` (PEM,
 * the newlines escaped as `\n`), and read at `GCS_PHOTOS_PUBLIC_URL` when set, at `https://storage.googleapis.com/<bucket>` otherwise.
 * Without a bucket, `PHOTOS_LOCAL=true` keeps the bytes in the database and serves them from this server at `PUBLIC_URL` (the server's own
 * address when not set), for a developer and the suites; with neither, adding a photo is refused by name, `PhotosNotConfigured`. A photo
 * added from an address is fetched with the guards of ADR 108 (https, a public host, 5 seconds, 10 MB). A listing placed from its address
 * is placed by the Base Adresse Nationale (`geocoder`, France only; a test gives a fake).
 * Akoste is an OAuth 2.1 resource server when `AUTH0_DOMAIN` (the tenant's domain) and `MCP_RESOURCE` (the resource's URI,
 * the audience its tokens carry) are set (ADR 103): the tokens the tenant signs for that resource are verified by its keys,
 * the email they carry is read under `AKOSTE_CLAIMS_NAMESPACE` (`https://akoste.app/` when not set), and the protected
 * resource metadata is served at its well-known paths. Without them, no such token proves anything, and nothing is published.
 * Akoste is also its own authorization server when `OAUTH_ISSUER` (the API's origin, no trailing slash), `MCP_RESOURCE` and
 * `OAUTH_SIGNING_KEYS` (a JSON Web Key Set of EC P-256 private keys, the first one signing) are set (ADR 137): the person
 * signs in there with the account's password and second factor and consents to an assistant, and its tokens are accepted
 * beside the tenant's. The protected resource metadata names the tenant while there is one, and Akoste's issuer once
 * `MCP_AUTHORIZATION_SERVER=akoste`, or when no tenant is configured.
 * When a person revokes an agent, the tenant is asked to forget the grant too, through the Management API application
 * `AUTH0_MGMT_CLIENT_ID` / `AUTH0_MGMT_CLIENT_SECRET` name (ADR 104, best effort); without them, Akoste's own fact alone refuses it.
 * The MCP server is served over Streamable HTTP at `/mcp`, stateless, beside the API, from the fragments under `exposure/`
 * (ADR 105); the STDIO entry builds the same server over the same application.
 * An engaging operation an agent asks for runs on an approval the person grants on the front end's page (ADR 100): its address is
 * `APPROVAL_PAGE_URL`, with `{id}` for the approval's id (`<first web origin>/approvals/{id}` when not set), answered to the asker.
 * Every request is held to Akoste's limits (ADR 158, `rateLimits.ts`), counted by account or by the client's address, which is
 * read from `X-Forwarded-For` only behind the proxies `TRUST_PROXY` names (a hop count, or addresses and CIDRs; none when not set);
 * `RATE_LIMITS=off` turns them off, for the test run alone. The requests are counted in the database, as the failed sign-ins and the
 * wrong promotion codes are: every instance counts in the same rows, and a restart forgets nothing (ADR 159).
 * A new context is wired here as those are: its module after the others, its routes as full paths from the root, as
 * Booking's and Listings' are (docs/adr/0016-listings-mounts-its-routes-from-the-root.md).
 */
export async function createApplication({
  logger = new ConsoleLogger({ debug: false }),
  apiPrefix = process.env.API_PREFIX || 'v1',
  port = Number(process.env.PORT || 10000),
  host = process.env.HOST || '127.0.0.1',
  webOrigins = String(process.env.WEB_ORIGINS || '')
    .split(',')
    .filter(Boolean),
  databaseUrl,
  quoteTtlSeconds = Number(process.env.QUOTE_TTL_SECONDS || 1800),
  requestTtlSeconds = Number(process.env.BOOKING_REQUEST_TTL_SECONDS || 86400),
  holdTtlSeconds = Number(process.env.HOLD_TTL_SECONDS || 900),
  paymentTtlSeconds = Number(process.env.PAYMENT_TTL_SECONDS || 3600),
  acceptedPaymentTtlSeconds = Number(process.env.ACCEPTED_PAYMENT_TTL_SECONDS || 86400),
  paymentReminderSeconds = Number(process.env.PAYMENT_REMINDER_SECONDS || 900),
  jobsIntervalSeconds = Number(process.env.JOBS_INTERVAL_SECONDS || 60),
  notifyUrl = process.env.NOTIFY_URL || undefined,
  smtpHost = process.env.SMTP_HOST || undefined,
  smtpPort = Number(process.env.SMTP_PORT || 465),
  smtpUser = process.env.SMTP_USER || '',
  smtpPassword = process.env.SMTP_PASSWORD || '',
  mailFrom = process.env.MAIL_FROM || undefined,
  mailer = undefined,
  vapidPublicKey = process.env.VAPID_PUBLIC_KEY || undefined,
  vapidPrivateKey = process.env.VAPID_PRIVATE_KEY || undefined,
  vapidSubject = process.env.VAPID_SUBJECT || undefined,
  pushSender = undefined,
  messageNoticeWindowSeconds = Number(process.env.MESSAGE_NOTICE_WINDOW_SECONDS || 900),
  paymentProviderUrl = process.env.PAYMENT_PROVIDER_URL || undefined,
  paymentProviderKey = process.env.PAYMENT_PROVIDER_KEY || '',
  paymentWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET || undefined,
  channexWebhookKey = process.env.CHANNEX_WEBHOOK_KEY || undefined,
  channexApiKey = process.env.CHANNEX_API_KEY || undefined,
  channexBaseUrl = process.env.CHANNEX_BASE_URL || undefined,
  channexProviderCode = process.env.CHANNEX_PROVIDER_CODE || 'OpenChannel',
  stripeSecretKey = process.env.STRIPE_SECRET_KEY || undefined,
  stripeWebhookSecrets = String(process.env.STRIPE_WEBHOOK_SECRET || '')
    .split(',')
    .map(secret => secret.trim())
    .filter(Boolean),
  stripeCheckoutReturnUrl = process.env.STRIPE_CHECKOUT_RETURN_URL || undefined,
  stripeOnboardingReturnUrl = process.env.STRIPE_ONBOARDING_RETURN_URL || undefined,
  stripePublishableKey = process.env.STRIPE_PUBLISHABLE_KEY || undefined,
  stripeFeePercent = Number(process.env.STRIPE_FEE_PERCENT || 1.5),
  stripeFeeFixed = Number(process.env.STRIPE_FEE_FIXED || 25),
  adminEmails = process.env.ADMIN_EMAILS || '',
  demoEmails = process.env.DEMO_EMAILS || '',
  testerEmails = process.env.TESTER_EMAILS || '',
  clockOffsetDays = Number(process.env.CLOCK_OFFSET_DAYS || 0),
  allowDestructiveMigrations = process.env.ALLOW_DESTRUCTIVE_MIGRATIONS === 'true',
  metricsPort = process.env.METRICS_PORT ? Number(process.env.METRICS_PORT) : undefined,
  writeLocks = writeLocksOf(process.env),
  transferConfirmDays = Number(process.env.TRANSFER_CONFIRM_DAYS || 7),
  emailCodeTtlSeconds = Number(process.env.EMAIL_CODE_TTL_SECONDS || 900),
  emailVerificationCodes = new RandomEmailVerificationCodes(),
  gcsPhotosBucket = process.env.GCS_PHOTOS_BUCKET || undefined,
  gcsServiceAccountEmail = process.env.GCS_SERVICE_ACCOUNT_EMAIL || '',
  gcsServiceAccountKey = process.env.GCS_SERVICE_ACCOUNT_KEY || '',
  gcsPhotosPublicUrl = process.env.GCS_PHOTOS_PUBLIC_URL || undefined,
  photosLocal = process.env.PHOTOS_LOCAL === 'true',
  voiceUrl = process.env.VOICE_URL || undefined,
  narrationVoice,
  publicUrl = process.env.PUBLIC_URL || undefined,
  listingPhotoFiles,
  mcpPhotoOrigins = [],
  photoNetwork = {},
  photoFetcher = new HttpPhotoFetcher(photoNetwork),
  calendarNetwork = {},
  geocoder = new BanAddressGeocoder(),
  openRouteServiceApiKey = process.env.OPENROUTESERVICE_API_KEY || undefined,
  openRouteServiceUrl = process.env.OPENROUTESERVICE_URL || OPENROUTESERVICE_URL,
  transitTimetableUrl = process.env.TRANSIT_TIMETABLE_URL || undefined,
  weatherForecastUrl = process.env.WEATHER_FORECAST_URL || undefined,
  weatherForecastApiKey = process.env.WEATHER_FORECAST_API_KEY || undefined,
  dataTourismeApiKey = process.env.DATATOURISME_API_KEY || undefined,
  dataTourismeUrl = process.env.DATATOURISME_URL || undefined,
  dataTourismeFilesUrl = process.env.DATATOURISME_FILES_URL || undefined,
  wikipediaApiUrl = process.env.WIKIPEDIA_API_URL || undefined,
  authorizationServerDomain = process.env.AUTH0_DOMAIN || undefined,
  mcpResource = process.env.MCP_RESOURCE || undefined,
  claimsNamespace = process.env.AKOSTE_CLAIMS_NAMESPACE || undefined,
  delegatedTokens,
  managementClientId = process.env.AUTH0_MGMT_CLIENT_ID || undefined,
  managementClientSecret = process.env.AUTH0_MGMT_CLIENT_SECRET || undefined,
  providerGrants,
  approvalPageUrl = process.env.APPROVAL_PAGE_URL || undefined,
  accountTokenKey = process.env.ACCOUNT_TOKEN_KEY || undefined,
  oauthIssuer = process.env.OAUTH_ISSUER || undefined,
  oauthSigningKeys = process.env.OAUTH_SIGNING_KEYS || undefined,
  mcpAuthorizationServer = process.env.MCP_AUTHORIZATION_SERVER || undefined,
  oauthFetch,
  signInAttempts: givenSignInAttempts,
  openaiAppsChallenge = process.env.OPENAI_APPS_CHALLENGE || undefined,
  trustProxy = trustProxyOf(process.env.TRUST_PROXY),
  rateLimits = process.env.RATE_LIMITS !== 'off',
  background = true,
  reservableFeatures,
}: {
  logger?: Logger;
  apiPrefix?: string;
  port?: number;
  host?: string;
  webOrigins?: string[];
  databaseUrl?: string;
  quoteTtlSeconds?: number;
  requestTtlSeconds?: number;
  holdTtlSeconds?: number;
  paymentTtlSeconds?: number;
  /** The time a traveller has to pay a request its host accepted (ACCEPTED_PAYMENT_TTL_SECONDS, ADR 120). */
  acceptedPaymentTtlSeconds?: number;
  /** How long before its deadline the traveller of a booking not paid yet is reminded (PAYMENT_REMINDER_SECONDS). */
  paymentReminderSeconds?: number;
  jobsIntervalSeconds?: number;
  notifyUrl?: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPassword?: string;
  mailFrom?: string;
  /** What sends the notices' emails in place of SMTP_HOST's server: a spec's own, to read what was sent. */
  mailer?: Mailer;
  /** The VAPID key pair the push notices are signed with (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, ADR 129): without both, nothing is pushed. */
  vapidPublicKey?: string;
  vapidPrivateKey?: string;
  /** Who sends the pushes, as the push services read it (VAPID_SUBJECT): `mailto:` MAIL_FROM when not set. */
  vapidSubject?: string;
  /** What sends each push in place of the Web Push protocol: a spec's own, to read what was pushed. */
  pushSender?: PushSender;
  messageNoticeWindowSeconds?: number;
  paymentProviderUrl?: string;
  paymentProviderKey?: string;
  paymentWebhookSecret?: string;
  /** The key Channex sends its updates with (CHANNEX_WEBHOOK_KEY, ADR 151): without it, no update is believed. */
  channexWebhookKey?: string;
  /** Akoste's access to Channex (CHANNEX_API_KEY, CHANNEX_BASE_URL): without both, no reservation is told, each noted as not told. */
  channexApiKey?: string;
  channexBaseUrl?: string;
  channexProviderCode?: string;
  stripeSecretKey?: string;
  stripeWebhookSecrets?: string[];
  stripeCheckoutReturnUrl?: string;
  stripeOnboardingReturnUrl?: string;
  stripePublishableKey?: string;
  stripeFeePercent?: number;
  stripeFeeFixed?: number;
  adminEmails?: string;
  demoEmails?: string;
  /** The test accounts' emails, comma-separated (ADR 212). */
  testerEmails?: string;
  clockOffsetDays?: number;
  /**
   * Whether a destructive migration (a table, a column or a schema dropped, a rename, a truncation, a deletion, a type changed) may run
   * at this start (ADR 209): `ALLOW_DESTRUCTIVE_MIGRATIONS=true`, set for the one deployment that follows a backup, and only then.
   */
  allowDestructiveMigrations?: boolean;
  /**
   * The port the metrics are served on (ADR 211), `METRICS_PORT`, beside the API's and never through the ingress; none: nothing is
   * measured nor served. Port 0 asks the OS for a free one (tests); `metricsAddress` then says which.
   */
  metricsPort?: number;
  /**
   * How write transactions keep out of each other's way (ADR 217, ADR 218): `global` (the default) or `resources`, `WRITE_LOCKS`;
   * a test or the benchmark passes it here.
   */
  writeLocks?: WriteLocks;
  transferConfirmDays?: number;
  emailCodeTtlSeconds?: number;
  emailVerificationCodes?: IEmailVerificationCodes;
  gcsPhotosBucket?: string;
  gcsServiceAccountEmail?: string;
  gcsServiceAccountKey?: string;
  gcsPhotosPublicUrl?: string;
  /** The local stand-in for the bucket: the bytes in the database, served by this server (`PHOTOS_LOCAL=true`). */
  photosLocal?: boolean;
  /** The server's own voice, its deployable inside the cluster (`VOICE_URL`, ADR 240): none, and the guides are told by the device's. */
  voiceUrl?: string;
  /** The voice itself, for a suite that gives its own; otherwise the deployable at `voiceUrl`, or none. */
  narrationVoice?: INarrationVoice;
  publicUrl?: string;
  /** The object store itself, for a suite that gives its own; otherwise the bucket, the stand-in, or none, as the options say. */
  listingPhotoFiles?: IListingPhotoFiles;
  /** Where a suite's own object store serves the photos from: the origins the MCP views may load them from (ADR 135). */
  mcpPhotoOrigins?: string[];
  /** The network the guarded fetcher of a photo's address uses: the suites give a fake `fetch` and resolver, the machine's otherwise. */
  photoNetwork?: { fetch?: typeof fetch; resolve?: HostResolver };
  /** What an address holds, for a suite that gives its own: the guarded HTTP fetcher over `photoNetwork` otherwise. */
  photoFetcher?: IPhotoFetcher;
  /** The network the guarded fetch of the outside calendars uses (ADR 157): the suites give their own `fetch` and resolver, the machine's otherwise. */
  calendarNetwork?: { fetch?: typeof fetch; resolve?: HostResolver };
  /** Where an address is, for a listing placed from its address: the Base Adresse Nationale when not given; a test gives a fake. */
  geocoder?: IAddressGeocoder;
  /**
   * The key of openrouteservice, which times a search by journey (ADR 175; `OPENROUTESERVICE_API_KEY`, a secret): none, and a search
   * by journey is refused, every other one runs.
   */
  openRouteServiceApiKey?: string;
  /** Where openrouteservice answers (`OPENROUTESERVICE_URL`): its public API when not given; a test gives a fake's. */
  openRouteServiceUrl?: string;
  /**
   * Where the timetable of the trains and coaches is published, as a GTFS zip (ADR 177; `TRANSIT_TIMETABLE_URL`, the SNCF's open data
   * in production): Akoste times a journey by public transport from it. None, and such a journey is refused, the others run.
   */
  transitTimetableUrl?: string;
  /**
   * Where a weather forecast answers, in Open-Meteo's shape (ADR 188; `WEATHER_FORECAST_URL`, `https://api.open-meteo.com/v1/forecast`
   * or a server of one's own): a trip's « now » carries the weather where it is. None, and it is answered without the weather.
   */
  weatherForecastUrl?: string;
  /** The key of Open-Meteo's customer API (`WEATHER_FORECAST_API_KEY`), sent with each forecast asked; none for its public API. */
  weatherForecastApiKey?: string;
  /**
   * The key of DATAtourisme's API (`DATATOURISME_API_KEY`, a secret, ADR 189): the events and the places to visit proposed around a
   * trip's stage. None, and they are read from DATAtourisme's files (`dataTourismeFilesUrl`), or refused TourismNotConfigured.
   */
  dataTourismeApiKey?: string;
  /** Where DATAtourisme's API answers (`DATATOURISME_URL`), `https://api.datatourisme.fr/v1` by default. */
  dataTourismeUrl?: string;
  /**
   * The description of DATAtourisme's dataset on data.gouv.fr (`DATATOURISME_FILES_URL`, ADR 189), whose regional CSV files are read
   * when no API key is configured: no pictures and no opening hours, but no key.
   */
  dataTourismeFilesUrl?: string;
  /**
   * Where the pictures of the places proposed around a stage are looked for when their source gave none (ADR 190): a MediaWiki API,
   * `{lang}` for the language (`WIKIPEDIA_API_URL`, `https://{lang}.wikipedia.org/w/api.php`). None, and they are proposed without.
   */
  wikipediaApiUrl?: string;
  /** The authorization server's domain (`<tenant>.eu.auth0.com`), with `mcpResource` (ADR 103); none: no delegated token is accepted. */
  authorizationServerDomain?: string;
  mcpResource?: string;
  /** The token a plugin directory verifies the MCP host with (`OPENAI_APPS_CHALLENGE`, ADR 113); none: the path answers 404. */
  openaiAppsChallenge?: string;
  claimsNamespace?: string;
  /** The verifier of the authorization server's tokens; a test gives one that knows its tokens, instead of the one over the tenant's keys. */
  delegatedTokens?: IDelegatedTokens;
  /** The Management API application that deletes a person's grant to a client they revoked (ADR 104); none: nothing is asked. */
  managementClientId?: string;
  managementClientSecret?: string;
  /** The provider's grants; a test gives one that records what it is asked, instead of the one over the tenant's Management API. */
  providerGrants?: IProviderGrants;
  /** Where the person grants an approval (ADR 100): the front end's page, `{id}` standing for the approval's id. */
  approvalPageUrl?: string;
  /**
   * The key Akoste's own tokens are signed with (ADR 155), ACCOUNT_TOKEN_KEY: 64 hexadecimal characters or more (32 bytes). Without
   * it, the key the database keeps is used, made once.
   */
  accountTokenKey?: string;
  /** Akoste's own issuer (ADR 137), the API's origin; a function when a suite knows it only once the server listens. */
  oauthIssuer?: string | (() => string);
  /** The JSON Web Key Set of the private keys Akoste's tokens are signed with (ADR 137). */
  oauthSigningKeys?: string;
  /** Which authorization server the protected resource metadata names: `akoste`, or the tenant's while there is one. */
  mcpAuthorizationServer?: string;
  /** What fetches a client's metadata document, for a suite that gives its own network. */
  oauthFetch?: typeof fetch;
  /**
   * The failed sign-ins counted against guessing, the API's and the authorization server's page alike (ADR 137); when not given,
   * counted in the database, for every instance and across a restart (ADR 159).
   */
  signInAttempts?: SignInAttempts;
  /**
   * The proxies believed about the client's address (`TRUST_PROXY`, ADR 158): a hop count (`1`, the ingress in front), or addresses
   * and CIDRs, comma-separated. Not set: none is, and the limits count by the connection's address.
   */
  trustProxy?: number | string;
  /** Whether the requests are held to Akoste's limits (ADR 158): always, unless `RATE_LIMITS=off` (the test run's). */
  rateLimits?: boolean;
  /**
   * Whether this process does the application's work nobody asks for (ADR 158): it migrates the database, relays what a previous
   * run left in the outbox, runs the sweeps and the notice sender, and marks the demo and welcomed accounts. The API's server
   * does; the STDIO entry does not, so that a client started against a database never pays, refunds or emails anyone by itself.
   */
  background?: boolean;
  /**
   * The features the code declares reservable (ADR 223): the release's own catalogue, which is empty until a feature is written for a
   * client; a test gives one of its own.
   */
  reservableFeatures?: ReservableFeatures;
} = {}): Promise<FastifyApplication> {
  // The state is kept in the PostgreSQL database `databaseUrl` names; without one, the application gets a database of its own
  // on the test server (the tests give none). Every adapter is constructed before the database is migrated (ADR 44).
  const database = await PostgresDatabase.open(databaseUrl ?? (await createEphemeralUrl()), { writeLocks });
  if (writeLocks === 'resources')
    logger.warn('Write transactions lock the resources they touch, not the whole database (ADR 217)');
  // Akoste's date is the machine's time plus CLOCK_OFFSET_DAYS days, a whole number, 0 when not set (ADR 59).
  if (!Number.isInteger(clockOffsetDays)) throw new Error('CLOCK_OFFSET_DAYS is a whole number of days');
  const clock = akosteClock(clockOffsetDays, systemClock);
  // The counters held against guessing and the requests' limits are kept in the database, written outside any request's transaction,
  // so that every instance counts in the same rows and a restart or a deploy forgets nothing (ADR 159).
  const signInAttempts = givenSignInAttempts ?? new SignInAttempts(new PostgresSignInFailures(database), clock);
  const rateLimitCounts = new PostgresRateLimits(database, clock);
  // Who follows every operation is an administrator, whom Accounts decides (ADR 155): Accounts is wired below, on the Tracker's bus.
  const tracker = trackerWiring(database, clock, new TrackerAccountsAdministrators(() => accounts.accountQueries));
  // Every command is stored before it runs, and forgotten once decided (ADR 219): one whose process stopped is run again, under the
  // same id, by the process that recovers it. The context it runs in is one its request would have had. A process that stops gives
  // back the commands it still holds and wakes the others, which take them at once (ADR 221).
  const wakeUps = database.wakeUps();
  const durable: DurableCommandBus = new DurableCommandBus(tracker.eventBus, new PostgresCommandStore(database), {
    contextOf: (traceId, auth): ExecutionContext => app.executionContext(traceId, auth),
    decided: async id => {
      const record = await tracker.operationRecords.findById(id);
      return record?.status === OperationStatus.SUCCESS || record?.status === OperationStatus.ERROR;
    },
    wake: () => wakeUps.wake('commands'),
  });
  // A proof of transfer nobody answered reads unconfirmed TRANSFER_CONFIRM_DAYS days after it was sent, 7 when not set (feature 73).
  if (!Number.isInteger(transferConfirmDays) || transferConfirmDays < 0) {
    throw new Error('TRANSFER_CONFIRM_DAYS is a whole number of days, 0 or more');
  }
  // A code to verify an email is valid EMAIL_CODE_TTL_SECONDS seconds, a whole number, 1 or more (request 76).
  if (!Number.isInteger(emailCodeTtlSeconds) || emailCodeTtlSeconds < 1) {
    throw new Error('EMAIL_CODE_TTL_SECONDS is a whole number of seconds, 1 or more');
  }
  // The authorization server's tokens are verified by the keys it publishes, for Akoste's resource and no other (ADR 103).
  const issuer = authorizationServerDomain
    ? `https://${authorizationServerDomain.replace(/^https?:\/\//, '').replace(/\/$/, '')}/`
    : undefined;
  // Akoste's own authorization server, beside the tenant while it is retired (ADR 137).
  const ownSigningKeys = oauthSigningKeys ? signingKeysOf(oauthSigningKeys) : undefined;
  const ownIssuer = oauthIssuer && mcpResource && ownSigningKeys ? oauthIssuer : undefined;
  const ownIssuerNow = () => (typeof ownIssuer === 'function' ? ownIssuer() : ownIssuer!).replace(/\/$/, '');
  const oauthStore = ownIssuer ? new PostgresOAuthStore(database) : undefined;
  let oauthCookieKey = '';
  const advertised =
    ownIssuer && (mcpAuthorizationServer === 'akoste' || !issuer) ? 'akoste' : issuer ? 'provider' : undefined;
  const protectedResource: ProtectedResource | undefined =
    mcpResource && advertised
      ? {
          resource: mcpResource,
          get authorizationServers() {
            return [advertised === 'akoste' ? ownIssuerNow() : issuer!];
          },
        }
      : undefined;
  const providerTokens =
    delegatedTokens ??
    (issuer && mcpResource
      ? JwksDelegatedTokens.remote(issuer, mcpResource, claimsNamespace)
      : new NoDelegatedTokens());
  const tokensOfProvider =
    ownIssuer && ownSigningKeys && mcpResource
      ? new EachDelegatedTokens(
          new AkosteDelegatedTokens(
            ownIssuerNow,
            mcpResource,
            { keys: ownSigningKeys.map(publicHalf) },
            async grantId => (await oauthStore!.epochOf(grantId)) !== null,
          ),
          providerTokens,
        )
      : providerTokens;
  // The page where the person grants an approval is the front end's: its address is configuration, never a route of this server.
  const approvalPage = (id: string): string =>
    (approvalPageUrl ?? `${webOrigins[0] ?? `http://localhost:${port}`}/approvals/{id}`).replace('{id}', id);
  const tenantGrants: IProviderGrants =
    providerGrants ??
    (authorizationServerDomain && managementClientId && managementClientSecret
      ? new Auth0ProviderGrants(authorizationServerDomain, managementClientId, managementClientSecret)
      : new NoProviderGrants());
  const grantsOfProvider: IProviderGrants = oauthStore
    ? {
        revoke: (at, subject, clientId) => tenantGrants.revoke(at, subject, clientId),
        forgetAccount: (accountId, clientId) => oauthStore.forget(accountId, clientId),
      }
    : tenantGrants;
  // Accounts asks Listings which listings an organisation holds, over Listings' read model; Listings asks Accounts whether
  // the caller owns an organisation, over Accounts' read model. Each read model is stateless over the one database (ADR 26).
  const accounts = accountsWiring(
    database,
    new ListingsOfOrganisations(new PostgresListingQueries(database)),
    // A traveller's export asks Booking, Listings and Payments what they hold, over their read models (ADR 51).
    new BookingsOfTravellers(
      new PostgresBookingQueries(database, clock),
      new PostgresQuoteQueries(database),
      new PostgresHoldQueries(database),
    ),
    new FavouritesOfTravellers(new PostgresFavouriteQueries(database)),
    new ReceiptsOfTravellers(new PostgresReceiptQueries(database)),
    // Closing an account is refused while a stay is to come, which Booking's read model answers (ADR 52).
    new StaysOfAccounts(new PostgresBookingQueries(database, clock)),
    // A traveller's passport reads their bookings from Booking, and where listings are and their settings from Listings (ADR 145).
    {
      stays: new StaysOfTravellers(new PostgresBookingQueries(database, clock)),
      places: new PlacesOfListings(new PostgresListingQueries(database)),
      appreciations: new AppreciationsOfStays(new PostgresStayReviewQueries(database)),
      settingNames: new SettingNamesOfListings(new PostgresListingQueries(database)),
      // The page an upload link opens is the site's, at the first web origin, as a listing's (ADR 130).
      uploadPage: secret => `${webOrigins[0] ?? publicUrl ?? `http://localhost:${port}`}/passport-photo/#${secret}`,
      // A photo an assistant sends by address is fetched with the guards of a listing photo's, its refusals said in Accounts' words.
      photos: {
        async fetch(url) {
          const fetched = await photoFetcher.fetch(url);
          if (fetched.isSuccess()) return { bytes: fetched.data.bytes };
          const { type, context } = fetched.error as { type: string; context?: { reason?: unknown } };
          const reason = typeof context?.reason === 'string' ? context.reason : type;
          if (type === 'PhotoUrlNotAllowed') return { refused: 'notAllowed', reason };
          if (type === 'InvalidPhotoSize') return { refused: 'tooLarge', reason };
          return { refused: 'unreachable', reason };
        },
      },
    },
    adminEmails,
    clock,
    emailCodeTtlSeconds,
    emailVerificationCodes,
    // Two-factor codes follow the machine's own clock, never CLOCK_OFFSET_DAYS: a code is the one the authenticator app shows (request 77).
    systemClock,
    undefined,
    undefined,
    tokensOfProvider,
    grantsOfProvider,
    approvalPage,
    undefined,
    accountTokenKey,
  );
  // Listings shows the discounts and the extra guest fee of a listing from Pricing's read model, which is stateless over the one database (ADR 45).
  const collaborators = new AccountsCollaborators(accounts.organisationQueries);
  // Regulations keeps the registration rule of each city (feature 79, ADR 81). It is wired before Listings, which reads a city's rule
  // through its port CityRegistrations, answered from Regulations' read model; it asks Accounts who an administrator is.
  const regulations = regulationsWiring(
    database,
    new RegulationsAccountsAdministrators(accounts.accountQueries),
    clock,
  );
  // The photos' bytes are the bucket's when one is named, the database's with the local stand-in, and nobody's otherwise: then an add
  // is refused by name and the rest runs (feature listing-photos, ADR 108). The stand-in's address is the server's own once it listens.
  const localPhotoFiles =
    listingPhotoFiles === undefined && gcsPhotosBucket === undefined && photosLocal
      ? new PostgresListingPhotoFiles(database, () => `${publicUrl ?? app.address}/${apiPrefix}`)
      : undefined;
  const photoFiles: IListingPhotoFiles =
    listingPhotoFiles ??
    (gcsPhotosBucket
      ? new GoogleCloudStoragePhotoFiles({
          bucket: gcsPhotosBucket,
          serviceAccountEmail: gcsServiceAccountEmail,
          serviceAccountKey: gcsServiceAccountKey,
          publicBaseUrl: gcsPhotosPublicUrl,
        })
      : (localPhotoFiles ?? new NoListingPhotoFiles()));
  // Listings and Booking show each listing's rating from Reviews' published reviews, read from its read model (ADR 61).
  const listings = listingsWiring(
    database,
    new AccountsHosts(accounts.accountQueries),
    collaborators,
    new PricingOfListings(new PostgresListingPriceQueries(database)),
    new ListingsRatings(new PostgresStayReviewQueries(database)),
    clock,
    // Reinstating a listing suspended by moderation asks whether the caller is an administrator, which Accounts decides (ADR 67).
    new ListingsAccountsAdministrators(accounts.accountQueries),
    // Publishing a listing asks Regulations whether its city requires a registration number, and its pattern (feature 79, ADR 81).
    new RegulationsCityRegistrations(regulations.queries),
    // Showing a listing shows its city's tourist tax rule, which Regulations keeps (feature 91, ADR 90).
    new RegulationsListingsCityTouristTaxes(regulations.queries),
    // Changing a listing's currency asks Booking whether it has a booking or a quote still valid (feature 87, ADR 86).
    new BookingCommitments(new PostgresBookingQueries(database, clock), new PostgresQuoteQueries(database)),
    // Publishing a listing needs the caller to have accepted the terms in force, which Accounts keeps (request 98, ADR 96).
    new ListingsAccountsTermsAcceptances(accounts.accountQueries, clock),
    photoFiles,
    photoFetcher,
    // Publishing a listing an agent asks for runs on the person's approval, used once in a transaction of Accounts' own (ADR 100).
    new ListingsAccountsApprovals(new PostgresApprovalUses(database)),
    // Placing a listing from its address asks the Base Adresse Nationale, for a listing in France.
    geocoder,
    // The checklist of a listing's journey links to the front end's pages.
    webOrigins[0] ?? publicUrl ?? `http://localhost:${port}`,
    // The checklist advises bookings on request for a listing that follows outside calendars, which Booking answers (calendar-sync-health).
    new BookingFollowedCalendars(new PostgresOutsideCalendarQueries(database)),
    // A listing's history reads its bookings, the reviews of its stays, its claims, the reports about it and the names of the people
    // it speaks of, each from the read model of the context that keeps them (ADR 167).
    {
      bookings: new BookingHistoriesOfListings(new PostgresBookingQueries(database, clock)),
      reviews: new ReviewHistoryOfListings(new PostgresStayReviewQueries(database)),
      claims: new ClaimsOfListings(new PostgresClaimQueries(database)),
      reports: new ReportsOfListings(new PostgresReportQueries(database)),
      people: new PeopleOfListings(new PostgresPassportQueries(database)),
    },
  );
  // Pricing is declared after Listings: its copy of the prices reads the listings' tables (ADR 45). It asks Listings whose listing it
  // is, and Accounts who manages the organisation it is in, over their read models.
  // The exchange rates are set by an administrator, whom Accounts decides from ADMIN_EMAILS, and the time they are set is the clock's (feature 88, ADR 87).
  const pricing = pricingWiring(
    database,
    new ListingsHosts(listings.listingQueries, accounts.organisationQueries),
    new PricingAccountsAdministrators(accounts.accountQueries),
    clock,
  );
  // The provider Payments pays through: one instance, shared with Sustainability's question whether a provider is configured (feature 80)
  // and with the quotes' card fee, which Pricing asks of the provider's fee schedule (feature 90, ADR 89).
  // Stripe Connect when STRIPE_SECRET_KEY is set (docs/brief.md §4.7, ADR 31), the provider at PAYMENT_PROVIDER_URL otherwise, none without either.
  // Each reads its own webhooks into Akoste's events; the signature's age is held to the machine's time, as the provider stamps it.
  const frontEnd = webOrigins[0] ?? publicUrl ?? `http://localhost:${port}`;
  // Each request Stripe is sent under a key is journaled beside any transaction, and one with no certain answer for 23 hours is held
  // for an administrator to reconcile (ADR 206).
  const providerRequests = new PostgresProviderRequests(database);
  const stripe = stripeSecretKey
    ? new StripeApi(stripeSecretKey, undefined, undefined, undefined, providerRequests)
    : undefined;
  const paymentProvider = stripe
    ? new StripePaymentProvider(stripe, {
        checkoutReturnUrl: stripeCheckoutReturnUrl ?? `${frontEnd}/bookings/{reference}`,
        onboardingReturnUrl: stripeOnboardingReturnUrl ?? `${frontEnd}/host/payouts/`,
        publishableKey: stripePublishableKey,
        cardCheckReturnUrl: `${frontEnd}{path}`,
        feePercent: stripeFeePercent,
        feeFixed: stripeFeeFixed,
        machineClock: systemClock,
        checkoutExpiries: providerRequests,
      })
    : paymentProviderUrl
      ? new HttpPaymentProvider(paymentProviderUrl, paymentProviderKey)
      : new NoPaymentProvider();
  const paymentWebhooks = stripe
    ? new StripeWebhooks(stripeWebhookSecrets, stripe)
    : new SignedProviderWebhooks(new HmacWebhookSignatures(paymentWebhookSecret));
  // Messaging asks Listings who hosts a listing and who acts for it, and Booking which bookings a traveller has of it, over their
  // read models (ADR 54).
  // Hotels (ADR 109, the hotels storm) asks Accounts who owns, manages or views an organisation and whether its owner declared its
  // trader information, Listings what a unit's listing is, and Booking what each night of a unit is, each through a port it owns,
  // answered over their read models.
  const hotels = hotelsWiring(
    database,
    new AccountsEstablishmentActors(accounts.organisationQueries, accounts.accountQueries),
    new ListingsUnitListings(listings.listingQueries),
    new BookingUnitNights(new CalendarNightsOfListings(new PostgresListingCalendars(database))),
    clock,
    new AccountsExampleHosts(accounts.accountQueries),
  );
  // Distribution (ADR 151) asks Accounts who may connect an establishment and Hotels its room types and the type of a unit, each through
  // a port it owns over their read models; Channex's updates are held by CHANNEX_WEBHOOK_KEY, and its reservations told with
  // CHANNEX_API_KEY at CHANNEX_BASE_URL, or noted as not told without them.
  // Trips reads Booking's and Listings' read models for a stage's booking, and Accounts' passports for its members' names (ADR 179);
  // the weather where a trip is, from the forecast at WEATHER_FORECAST_URL, or none without it (ADR 188); the events around a stage
  // from DATAtourisme with DATATOURISME_API_KEY, or refused without it (ADR 189); their pictures, where DATAtourisme has none, from
  // the encyclopedia at WIKIPEDIA_API_URL, or none without it (ADR 190).
  // DATAtourisme's files, read when no key is configured: one store for the events and the places alike (ADR 189).
  const tourismFiles =
    !dataTourismeApiKey && dataTourismeFilesUrl ? new DataTourismeFiles(dataTourismeFilesUrl, clock) : null;
  const trips = tripsWiring(
    database,
    new BookingTripBookings(new PostgresBookingQueries(database, clock), listings.listingQueries),
    new AccountsTripMembers(new PostgresPassportQueries(database)),
    clock,
    frontEnd,
    weatherForecastUrl ? new OpenMeteoTripWeather(weatherForecastUrl, weatherForecastApiKey) : new NoTripWeather(),
    dataTourismeApiKey
      ? new DataTourismeTripEvents(dataTourismeApiKey, dataTourismeUrl)
      : (tourismFiles ?? new NoTripEvents()),
    dataTourismeApiKey
      ? new DataTourismeTripSights(dataTourismeApiKey, dataTourismeUrl)
      : (tourismFiles ?? new NoTripSights()),
    wikipediaApiUrl ? new WikipediaTripPictures(wikipediaApiUrl) : new NoTripPictures(),
    // The legs between stages, by the roads' service when the server has its key (ADR 229); estimated otherwise.
    openRouteServiceApiKey
      ? new OpenRouteServiceTripRoutes(openRouteServiceApiKey, openRouteServiceUrl)
      : new NoTripRoutes(),
    // A test account reads a trip's « now » on another day (ADR 230).
    new AccountsTripTesters(accounts.accountQueries),
    // The guides' narrations are told by the server's own voice, its deployable at VOICE_URL, and kept in the photos' store (ADR 240);
    // without a voice or a store, the guides are told by the device's voice.
    photoFiles instanceof NoListingPhotoFiles
      ? new NoNarrationVoice()
      : (narrationVoice ?? (voiceUrl ? new HttpNarrationVoice(voiceUrl) : new NoNarrationVoice())),
    new StoredNarrationSounds(photoFiles),
    // The walk mode is reserved first to accounts an administrator chooses, as Activations keeps them (ADR 223, ADR 245).
    new ActivationsTripFeatures(new PostgresFeatureActivationQueries(database), clock),
  );
  const distribution = distributionWiring(
    database,
    new DistributionAccountsActors(accounts.organisationQueries),
    new HotelsRoomTypes(new PostgresEstablishmentQueries(database)),
    new ChannexChannelUpdates(channexWebhookKey),
    channexApiKey && channexBaseUrl
      ? new ChannexChannelManager(channexBaseUrl, channexApiKey, channexProviderCode)
      : new NoChannelManager(),
    clock,
  );
  const messaging = messagingWiring(
    database,
    new MessagingListingsHosts(listings.listingQueries, accounts.organisationQueries),
    new MessagingBookingsOfTravellers(new PostgresBookingQueries(database, clock)),
    new MessagingPaidBookings(new PostgresBookingQueries(database, clock)),
    {
      accounts: new MessagingAccountsDirectory(accounts.accountQueries),
      hosts: new MessagingListingsHostAccounts(listings.listingQueries),
      travellers: new MessagingBookingsTravellerAccounts(new PostgresBookingQueries(database, clock)),
    },
    clock,
    new MessagingAccountsApprovals(new PostgresApprovalUses(database)),
  );
  const booking = bookingWiring(
    database,
    new ListingsTerms(listings.listingQueries),
    new AccountsTravellers(accounts.accountQueries),
    new AccountsContactDetails(accounts.accountQueries),
    new BookingAccountsHosts(accounts.accountQueries),
    // A stay is booked for open accounts only, read under each account's lock, which closing it takes too (ADR 224).
    new AccountsOpenAccounts(database, accounts.accountQueries),
    new BookingAccountsCollaborators(accounts.organisationQueries),
    // Booking shows a booking's payment from Payments' read model, which is stateless over the one database (ADR 32).
    new PaymentsOfBookings(new PostgresPaymentQueries(database, clock, transferConfirmDays)),
    // Booking asks Pricing for the price lines of a stay, from Pricing's read model (ADR 45), and takes the uses of a promotion code
    // through Pricing's port, in a transaction of its own (ADR 47).
    new PricingStayPrices(
      new PostgresListingPriceQueries(database),
      new PostgresPromotionCodeUses(database),
      // A quote for a listing in a country where an administrator says the card fee is passed on carries it as a line: Pricing asks
      // Regulations for the countries and the provider for its fee schedule, each time (feature 90, ADR 89).
      new CardFees(
        new RegulationsPassThroughCountries(regulations.passThroughQueries),
        new PaymentsFeeSchedule(new ProviderFeeSchedule(paymentProvider)),
      ),
      // A quote's tourist tax follows the city's rule, which Pricing asks Regulations for, when there is one (feature 91, ADR 90).
      new CityTouristTax(new RegulationsCityTouristTaxes(regulations.queries)),
    ),
    quoteTtlSeconds,
    requestTtlSeconds,
    holdTtlSeconds,
    paymentTtlSeconds,
    acceptedPaymentTtlSeconds,
    paymentReminderSeconds,
    // A search shows each listing's rating from Reviews' read model (ADR 61).
    new BookingRatings(new PostgresStayReviewQueries(database)),
    clock,
    // A search and a quote may show an indicative price in another currency, at the rates Pricing holds (feature 88, ADR 87).
    new PricingExchangeRates(new PostgresExchangeRateQueries(database)),
    // A booking that would pass its city's night cap is refused, and a listing shows the nights it has booked against the cap; Booking asks
    // Regulations for the cap, from Regulations' read model (feature 93, ADR 92).
    new CityNightCapsOfRegulations(regulations.queries),
    // Booking needs the traveller to have accepted the terms in force, and keeps the version a booking is made under (request 98, ADR 96).
    new BookingAccountsTermsAcceptances(accounts.accountQueries, clock),
    // A booking an agent asks for runs on the person's approval, used once in a transaction of Accounts' own (ADR 100, after ADR 47).
    new BookingAccountsApprovals(new PostgresApprovalUses(database)),
    // A free stay is asked for by a traveller whose card Payments verified, never charged; Booking asks from Payments' read model
    // (the free-hosting storm).
    new PaymentsTravellerCards(new PostgresCardCheckQueries(database)),
    // The tax a host has to declare for the stays taken elsewhere is read at the city's rate, which Booking asks Regulations for, from
    // Regulations' read model (the outside-stays storm).
    new CityTouristTaxesOfRegulations(regulations.queries),
    // The outside calendars a host links are fetched through the guarded fetch of an address a person gave (ADR 157).
    new HttpOutsideCalendars(calendarNetwork),
    // A journey by road is timed by openrouteservice when the server has its key (ADR 175), one by public transport by Akoste itself
    // from the published timetable when the server has its address (ADR 177); a journey whose service is not configured is refused.
    travelTimesOf(
      openRouteServiceApiKey
        ? new OpenRouteServiceTravelTimes(openRouteServiceApiKey, fetch, openRouteServiceUrl)
        : new NoTravelTimes(),
      transitTimetableUrl ? new TimetableTravelTimes(timetableAt(transitTimetableUrl), clock) : new NoTravelTimes(),
    ),
  );
  // Payments believes the provider, and asks Accounts whether the caller is a host (docs/adr/0031). Without a provider URL
  // it is wired all the same: what needs the provider is refused, and the rest runs as before.
  // Payments asks Listings who may refund a booking and who may read its refunds, over Listings' and Accounts' read models (ADR 36).
  const payments = paymentsWiring(
    database,
    new PaymentsAccountsHosts(accounts.accountQueries),
    new ListingsActors(listings.listingQueries, accounts.organisationQueries),
    // The yearly report on hosts (feature 94, ADR 93) reads the stays of a year from Booking's read model, each listing's country from
    // Listings' and the rates an administrator set from Pricing's, each through a port Payments owns.
    new BookingStayNights(new PostgresBookingQueries(database, clock)),
    // A stay's invoice is issued from the lines the booking kept, read from Booking's read model through a port Payments owns (ADR 149).
    new BookingStayInvoiceLines(new PostgresBookingQueries(database, clock)),
    new ListingsCountries(listings.listingQueries),
    // The direct transfer is offered on a verified listing only (ADR 73): Payments asks whether the booking's listing is, and whether a host
    // has one, through a port it owns, answered from Listings' read model (feature trusted-direct-transfer).
    new ListingsVerification(listings.listingQueries),
    new PaymentsExchangeRates(new PostgresExchangeRateQueries(database)),
    // Reconciliation asks whether the caller is an administrator, which Accounts decides from ADMIN_EMAILS (ADR 41).
    new AccountsAdministrators(accounts.accountQueries),
    paymentProvider,
    paymentWebhooks,
    clock,
    transferConfirmDays,
    // A refund an agent asks for runs on the person's approval, used once in a transaction of Accounts' own (ADR 100).
    new PaymentsAccountsApprovals(new PostgresApprovalUses(database)),
    // Bank details change only with the host's current password (ADR 156), checked as a sign-in checks it, and a wrong one counted
    // in the same sign-in attempts, so that this is no way around them.
    new AccountsPasswordConfirmations(
      accounts.accountQueries,
      (password, hash) => new ScryptPasswordHasher().verify(password, hash),
      signInAttempts,
    ),
    // A payment is asked of the provider at the total Booking states now, read from Booking's read model through a port Payments owns,
    // so that a move Payments has not heard yet is never paid at the old total (ADR 156).
    new BookingTotals(new PostgresBookingQueries(database, clock)),
    // A test host's listing is never paid by card (ADR 212): Payments asks whether the host is a test account, which Accounts marks.
    new AccountsTestHosts(accounts.accountQueries),
  );
  // Sustainability asks Booking whether a booking named with a donation is the donor's, and Payments whether a provider is configured and
  // the provider's page of a donation: each through its own port (feature 80, ADR 82).
  const sustainability = sustainabilityWiring(
    database,
    new BookingTravellerBookings(new PostgresBookingQueries(database, clock)),
    new PaymentsDonationPayments(new PostgresDonationPaymentQueries(database, paymentProvider)),
    // The transparency figures (feature 82, ADR 83): bookings confirmed from Booking's read model, the provider's fees from Payments' read
    // model, and who is an administrator from Accounts' read model.
    new BookingMonthlyBookings(new PostgresBookingQueries(database, clock)),
    new PaymentsProviderFees(payments.providerFeeQueries),
    new SustainabilityAccountsAdministrators(accounts.accountQueries),
    clock,
  );
  // Moderation keeps the reports for the administrators, whom Accounts decides from ADMIN_EMAILS (ADR 58).
  const moderation = moderationWiring(
    database,
    new ModerationAccountsAdministrators(accounts.accountQueries),
    new ModerationListingsHosts(listings.listingQueries, accounts.organisationQueries),
    clock,
    // An administrator's decision an agent asks for runs on their approval, used once in a transaction of Accounts' own (ADR 117).
    new ModerationAccountsApprovals(new PostgresApprovalUses(database)),
  );
  // Activations keeps the reservable features' activations (ADR 223): Accounts says who the administrators are, whether a beneficiary
  // exists and whom an account answers for, and an administrator's decision an agent asks for runs on their approval (ADR 117).
  const activations = activationsWiring(
    database,
    new ActivationsAccountsAdministrators(accounts.accountQueries),
    new ActivationsAccountsBeneficiaries(accounts.accountQueries, accounts.organisationQueries),
    new ActivationsAccountsApprovals(new PostgresApprovalUses(database)),
    clock,
    reservableFeatures,
  );
  // Reviews asks Booking whether a stay took place and who may read its booking, through Booking's own read models (ADR 59).
  // Reviews asks Listings whose listing a stay is and who manages its organisation, over their read models, for the host's review (ADR 60).
  const reviews = reviewsWiring(
    database,
    new BookingStays(
      new BookingStayFacts(
        new PostgresBookingQueries(database, clock),
        new ListingsTerms(listings.listingQueries),
        new BookingAccountsCollaborators(accounts.organisationQueries),
        new PaymentsOfBookings(new PostgresPaymentQueries(database, clock, transferConfirmDays)),
      ),
    ),
    new ReviewsListingHosts(listings.listingQueries, accounts.organisationQueries),
    // A host's rating answers 404 for an id no account has, which Accounts' read model says (ADR 61).
    new ReviewsAccountExists(accounts.accountQueries),
    clock,
  );
  // Support asks Booking whether a stay took place, who may read it and which side the caller is on, and Accounts who is an
  // administrator, through ports it owns (ADR 74).
  const support = supportWiring(
    database,
    new SupportBookingStays(
      new BookingStayFacts(
        new PostgresBookingQueries(database, clock),
        new ListingsTerms(listings.listingQueries),
        new BookingAccountsCollaborators(accounts.organisationQueries),
        new PaymentsOfBookings(new PostgresPaymentQueries(database, clock, transferConfirmDays)),
      ),
    ),
    new SupportAccountsAdministrators(accounts.accountQueries),
    // A claim shows the refund its decision made, as Payments' read model says it (request 72, ADR 75).
    new PaymentsClaimRefunds(new PostgresPaymentQueries(database, clock, transferConfirmDays)),
    // A host's damage claim is made against the deposit Payments holds, as its read model says it (the event-venues storm).
    new PaymentsHeldDeposits(new PostgresDepositQueries(database)),
    clock,
  );
  // Backoffice writes down every administrator decision another context announces, and an administrator reads them by subject (ADR 70).
  // Its dashboard counts what waits in Booking, Payments, Moderation and Support, through ports it owns over their read models (ADR 97).
  const backoffice = backofficeWiring(
    database,
    new BackofficeAccountsAdministrators(accounts.accountQueries),
    new BackofficeBookingCounts(new PostgresBookingQueries(database, clock)),
    new BackofficePaymentCounts(new PostgresPaymentQueries(database, clock, transferConfirmDays)),
    new BackofficeReportCounts(new PostgresReportQueries(database)),
    new BackofficeSupportCounts(new PostgresClaimQueries(database), new PostgresTicketQueries(database)),
    clock,
  );
  // A conversation's notices are at most one per `messageNoticeWindowSeconds` (feature 55, ADR 57): a whole number of seconds, 1 or more.
  if (!Number.isInteger(messageNoticeWindowSeconds) || messageNoticeWindowSeconds < 1) {
    throw new Error('MESSAGE_NOTICE_WINDOW_SECONDS is a whole number of seconds, 1 or more');
  }
  // Notifications keeps the account's notice preferences always (request 75); its notices are sent by email over SMTP when
  // SMTP_HOST is set, to the outside service at NOTIFY_URL otherwise, and without either they are not wired: nothing is owed,
  // stored or sent. The email goes to the address Accounts knows as it is sent, written in the language the notice was owed in,
  // with the site's pages at the first web origin.
  // Notifications asks each recipient's language (feature 86) over Accounts' read model: the notice keeps it, in the language it was owed in.
  const noticeMailer =
    mailer ??
    (smtpHost ? smtpMailer({ host: smtpHost, port: smtpPort, user: smtpUser, password: smtpPassword }) : undefined);
  if (noticeMailer && !mailFrom)
    throw new Error('MAIL_FROM is required with SMTP_HOST: the address the notices are sent from');
  // What a notice is about, read as the inbox reads it (ADR 168), and as a booking's email is named by (its thread).
  const notificationSubjects = new NotificationSubjects(
    new PostgresBookingQueries(database, clock),
    listings.listingQueries,
    new PostgresPassportQueries(database),
    new PostgresConversationQueries(database),
    new PostgresTeamConversationQueries(database),
  );
  const noticeService = noticeMailer
    ? new SmtpNoticeService(
        noticeMailer,
        new AccountsRecipientAddresses(accounts.accountQueries),
        mailFrom as string,
        webOrigins[0] ?? publicUrl ?? `http://localhost:${port}`,
        undefined,
        notificationSubjects,
      )
    : notifyUrl
      ? new HttpNoticeService(notifyUrl)
      : undefined;
  // The notices are pushed too, to the devices their recipient subscribed, when the VAPID keys are set (ADR 129): signed by
  // VAPID_SUBJECT, or by MAIL_FROM, with the site's pages at the first web origin. The private key is a secret of the deployment.
  if (Boolean(vapidPublicKey) !== Boolean(vapidPrivateKey))
    throw new Error(
      'VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY go together: the key pair the push notices are signed with',
    );
  const pushSubject = vapidSubject ?? (mailFrom ? `mailto:${mailFrom.replace(/^.*<([^>]+)>.*$/, '$1')}` : undefined);
  if (vapidPublicKey && !pushSubject)
    throw new Error('VAPID_SUBJECT (or MAIL_FROM) is required with the VAPID keys: who the push services may write to');
  const push =
    vapidPublicKey && vapidPrivateKey && pushSubject
      ? new WebPushNoticePush(
          database,
          { publicKey: vapidPublicKey, privateKey: vapidPrivateKey, subject: pushSubject },
          webOrigins[0] ?? publicUrl ?? `http://localhost:${port}`,
          pushSender,
        )
      : undefined;
  const notifications = notificationsWiring(
    database,
    new AccountsRecipientLanguages(accounts.accountQueries),
    noticeService,
    clock,
    messageNoticeWindowSeconds,
    push,
    new NotificationsAccountsAdministrators(accounts.accountQueries),
    notificationSubjects,
    new NotificationsAccountsOrganisationManagers(accounts.organisationQueries),
  );

  // What the operators watch (ADR 211): the requests, the database's transactions and connections, and counts read at each scrape.
  const metrics = metricsPort === undefined ? undefined : new Metrics();
  metrics?.observeDatabase(database, akosteCounts(database, providerRequests));
  // The API's public address, as a client outside reads it: the public URL when one is named, else the address the server listens
  // at, and the prefix its routes are mounted at. A calendar's address is handed out whole, for an application to open (ADR 227).
  const apiAddress = () => `${publicUrl ?? app.address}/${apiPrefix}`;
  const app = new FastifyApplication({
    ...(metrics && metricsPort !== undefined ? { metrics: { metrics, port: metricsPort } } : {}),
    logger,
    apiPrefix,
    port,
    host,
    webOrigins,
    authenticate: accounts.authenticate,
    protectedResource,
    unitOfWork: () => new PostgresUnitOfWork(database),
    ...(trustProxy !== undefined ? { trustProxy } : {}),
    ...(rateLimits ? { rateLimits: akosteRateLimits(apiPrefix, rateLimitCounts.store()) } : {}),
  })
    .setEventBus(durable)
    .registerModule(tracker.module)
    .registerModule(accounts.module)
    .registerModule(listings.module)
    .registerModule(booking)
    .registerModule(payments.module)
    .registerModule(pricing)
    .registerModule(messaging)
    .registerModule(hotels.module)
    .registerModule(distribution.module)
    .registerModule(trips.module)
    .registerModule(moderation.module)
    .registerModule(activations.module)
    .registerModule(backoffice.module)
    .registerModule(reviews)
    .registerModule(support)
    .registerModule(sustainability)
    .registerModule(notifications.module)
    .registerModule(regulations.module)
    .registerRoutes('/operations', operationRoutes, { operationsModule: tracker.module })
    .registerRoutes('/', accountRoutes, {
      accountsModule: accounts.module,
      tokens: accounts.tokens,
      attempts: signInAttempts,
    })
    .registerRoutes('/', actingRoutes, { accountsModule: accounts.module, tokens: accounts.tokens })
    .registerRoutes('/', accountLinkRoutes, { accountsModule: accounts.module })
    .registerRoutes('/', agentAccessRoutes, { accountsModule: accounts.module })
    .registerRoutes('/', approvalRoutes, { accountsModule: accounts.module })
    .registerRoutes('/', organisationRoutes, { accountsModule: accounts.module })
    .registerRoutes('/', traderRoutes, { accountsModule: accounts.module })
    .registerRoutes('/', passportRoutes, { accountsModule: accounts.module })
    .registerRoutes('/', listingRoutes, { listingsModule: listings.module })
    .registerRoutes('/', favouriteRoutes, { listingsModule: listings.module })
    .registerRoutes('/', hostPageRoutes, { listingsModule: listings.module })
    .registerRoutes('/', pricingRoutes, { pricingModule: pricing })
    .registerRoutes('/', ratesRoutes, { pricingModule: pricing })
    .registerRoutes('/', conversationRoutes, { messagingModule: messaging })
    .registerRoutes('/', teamRoutes, { messagingModule: messaging })
    .registerRoutes('/', reportRoutes, { moderationModule: moderation.module })
    .registerRoutes('/', flagRoutes, { moderationModule: moderation.module })
    .registerRoutes('/', featureRoutes, { activationsModule: activations.module })
    .registerRoutes('/', auditRoutes, { backofficeModule: backoffice.module })
    .registerRoutes('/', dashboardRoutes, { backofficeModule: backoffice.module })
    .registerRoutes('/', regulationsRoutes, { regulationsModule: regulations.module })
    .registerRoutes('/', feePassThroughRoutes, { regulationsModule: regulations.module })
    .registerRoutes('/', reviewRoutes, { reviewsModule: reviews })
    .registerRoutes('/', hotelRoutes, { hotelsModule: hotels.module })
    .registerRoutes('/', distributionRoutes, { distributionModule: distribution.module })
    .registerRoutes('/', channelWebhookRoutes, { updates: distribution.updates })
    .registerRoutes('/', claimRoutes, { supportModule: support })
    .registerRoutes('/', ticketRoutes, { supportModule: support })
    .registerRoutes('/', tripRoutes, { tripsModule: trips.module, api: apiAddress })
    .registerRoutes('/', donationRoutes, { sustainabilityModule: sustainability })
    .registerRoutes('/', monthlyDonationRoutes, { sustainabilityModule: sustainability })
    .registerRoutes('/', transparencyRoutes, { sustainabilityModule: sustainability })
    .registerRoutes('/', noticePreferenceRoutes, { notificationsModule: notifications.module })
    .registerRoutes('/', pushSubscriptionRoutes, { notificationsModule: notifications.module })
    .registerRoutes('/', notificationRoutes, { notificationsModule: notifications.module })
    .registerRoutes('/', searchRoutes, { bookingModule: booking })
    .registerRoutes('/', calendarRoutes, { bookingModule: booking })
    .registerRoutes('/', calendarLinkRoutes, { bookingModule: booking, api: apiAddress })
    .registerRoutes('/', importedCalendarsRoutes, { bookingModule: booking })
    .registerRoutes('/', outsideStaysRoutes, { bookingModule: booking })
    .registerRoutes('/', calendarConflictsRoutes, { bookingModule: booking })
    .registerRoutes('/', quoteRoutes, { bookingModule: booking })
    .registerRoutes('/', holdRoutes, { bookingModule: booking })
    .registerRoutes('/', bookingRoutes, { bookingModule: booking })
    .registerRoutes('/', hostRoutes, { bookingModule: booking })
    .registerRoutes('/', payoutRoutes, { paymentsModule: payments.module })
    .registerRoutes('/', cardCheckRoutes, { paymentsModule: payments.module })
    .registerRoutes('/', depositRoutes, { paymentsModule: payments.module })
    .registerRoutes('/', payoutPauseRoutes, { paymentsModule: payments.module })
    .registerRoutes('/', receiptRoutes, { paymentsModule: payments.module })
    .registerRoutes('/', invoiceRoutes, { paymentsModule: payments.module })
    .registerRoutes('/', statementRoutes, { paymentsModule: payments.module })
    .registerRoutes('/', earningsRoutes, { paymentsModule: payments.module })
    .registerRoutes('/', touristTaxRoutes, { paymentsModule: payments.module })
    .registerRoutes('/', bankDetailsRoutes, { paymentsModule: payments.module })
    .registerRoutes('/', paymentRoutes, { paymentsModule: payments.module })
    .registerRoutes('/', reconciliationRoutes, { paymentsModule: payments.module })
    .registerRoutes('/', providerRequestsRoutes, { paymentsModule: payments.module })
    .registerRoutes('/', paymentCostsRoutes, { paymentsModule: payments.module })
    .registerRoutes('/', hostsReportRoutes, { paymentsModule: payments.module })
    .registerRoutes('/', webhookRoutes, { webhooks: payments.webhooks, clock: systemClock });
  // The stand-in store's objects are served by this server, at the address the read model carries (feature listing-photos).
  if (localPhotoFiles) app.registerRoutes('/', localPhotoRoutes, { photoFiles: localPhotoFiles });

  // The MCP server over Streamable HTTP, at /mcp, beside the API (ADR 105): the same catalogue as the STDIO entry's.
  serveMcpOverHttp(app.fastify, {
    application: app,
    exposures: loadExposures(process.cwd()),
    operations: mcpOperations,
    logger,
    // The composed tools read Akoste's date from the one clock (ADR 171).
    clock,
    // A calendar's address is handed out whole: the public URL and the prefix (ADR 227).
    api: apiAddress,
    // How assistants use the tools, counted anonymously for the administrators (ADR 172).
    journal: new PostgresAssistantJournal(database, clock, id => accounts.accountQueries.isAdministrator(id)),
    // What each assistant's client said of the views, read by every copy of the API (ADR 220).
    clientViews: new PostgresMcpClientViews(database),
    info: { name: 'akoste', title: 'Akoste', version: process.env.npm_package_version ?? '0.1.0' },
    webOrigins,
    protectedResource,
    // The views' frames load the photos from where they are stored and from nowhere else (ADR 135): the bucket, or this server.
    apps: {
      // The site's origin, declared to ChatGPT as the views' domain (ADR 226), when it is served over https.
      domain: webOrigins.find(origin => origin.startsWith('https://')),
      photoOrigins: () =>
        photoOriginsOf([
          ...mcpPhotoOrigins,
          ...(listingPhotoFiles
            ? []
            : photoAddresses({
                gcsBucket: gcsPhotosBucket,
                gcsPublicUrl: gcsPhotosPublicUrl,
                localBaseUrl: localPhotoFiles ? (publicUrl ?? app.address) : undefined,
              })),
        ]),
    },
  });
  serveOpenAiAppsChallenge(app.fastify, openaiAppsChallenge);
  // The probes the orchestrator asks (ADR 200): alive while the process answers, ready while the database answers and it is not stopping.
  serveHealth(app.fastify, {
    get stopping() {
      return app.stopping;
    },
    reachDatabase: () => database.get('SELECT 1'),
  });

  // Akoste's own authorization server, under /oauth and at the discovery paths (ADR 137).
  if (ownIssuer && oauthStore && ownSigningKeys && mcpResource) {
    serveAuthorizationServer(app, {
      issuer: ownIssuerNow,
      resource: mcpResource,
      signingKeys: ownSigningKeys,
      cookieKey: () => oauthCookieKey,
      store: oauthStore,
      accounts: accounts.accountQueries,
      logger,
      // The site is the first web origin (production's config.env lists it first): the pages link to it.
      ...(webOrigins[0] ? { site: webOrigins[0] } : {}),
      ...(oauthFetch ? { fetch: oauthFetch } : {}),
      attempts: signInAttempts,
    });
  }

  if (!Number.isInteger(jobsIntervalSeconds) || jobsIntervalSeconds < 1) {
    throw new Error('JOBS_INTERVAL_SECONDS is a whole number of seconds, 1 or more');
  }

  // The file is closed when the server stops, so that a new application can open it again.
  app.fastify.addHook('onClose', async () => database.close());
  // Run after the drain below, before the database is closed: the commands this process stored and did not decide are given back,
  // and the other processes woken to take them now rather than once their claim lapses (ADR 221).
  app.fastify.addHook('onClose', async () => {
    await durable.release().catch(error => logger.error('The stored commands could not be given back', error));
  });
  // Fastify runs the close's hooks last added first: this one runs after the timers and the leadership are stopped, and before the
  // database is closed. It waits for the commands and reactions under way — one waiting for the provider outside its transaction
  // included (ADR 202) — and for the write transactions under way and queued, to end (ADR 200), for WRITE_DRAIN_MS at most: a stop
  // never cuts one in the middle while it can end.
  app.fastify.addHook('onClose', async () => {
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      (async () => {
        await tracker.eventBus.idle();
        await database.exclusive(async () => undefined);
      })().catch(() => undefined),
      new Promise(resolve => (timer = setTimeout(resolve, WRITE_DRAIN_MS))),
    ]);
    clearTimeout(timer);
  });

  // The tables of every context are made before anything reads or writes them, once, under the database's lock (ADR 44).
  // The notices' reactions are a module like the others, registered before the modules start.
  const { reactions, delivery } = notifications;
  if (reactions && delivery) app.registerModule(reactions);

  // A process that does no background work (the STDIO entry) migrates nothing either: it finds the tables the server made.
  // Each step of the schema is applied once, and none is when every one was already (ADR 209); a destructive migration only where
  // the deployment allows it, otherwise withheld and said.
  if (background) {
    const { applied, withheld } = await database.migrate({ allowDestructive: allowDestructiveMigrations });
    if (applied.length) logger.info(`The schema took ${applied.length} step(s): ${applied.join(', ')}`);
    for (const id of withheld) {
      logger.warn(
        `The destructive migration ${id} is withheld: it runs at a start with ALLOW_DESTRUCTIVE_MIGRATIONS=true (ADR 209)`,
      );
    }
  } else await database.attach();
  // The key the authorization server's cookies and forms are signed with, kept by the database across restarts and instances.
  if (oauthStore) oauthCookieKey = await database.setting('oauth.cookie-key', () => randomBytes(32).toString('hex'));
  await app.startModules();
  if (!background) return app;
  // The sweeps and the notice sender start only now, once the tables exist: the sender reads the notices on the
  // database's connection without the write lock, and a tick that fired during the migration's transaction, on a
  // slow machine, found no table yet and aborted that transaction (CI, 28 November).
  // The jobs send their commands on a timer, as nobody, every `jobsIntervalSeconds`: the requests whose time has passed expire, the
  // bookings not paid by their deadline lapse and their travellers are reminded before, the refunds owed are asked of the provider again, and the payouts owed to hosts are asked
  // of the provider (ADR 37), and the outside calendars the listings follow are fetched (feature 96); the event venues' deposits are held the
  // day before their event and let go of after it (the event-venues storm); the listing photos kept before ADR 157 are written again
  // without their metadata, a few each time, until none is owed (ADR 160); the feature reservations that end within thirty days are told,
  // and those whose date passed open (the feature-reservations storm); the members' reminders before their visits whose time has come
  // are told on their devices (the storm visit-reminder-push). The Tracker records each run
  // like any operation. The timer does not keep the process alive, and it is stopped before the file is closed (ADR 34).
  // Each command gets a context of its own: a context runs one transaction at a time, and the commands run concurrently.
  // However many processes serve the application, they run in one only: the one that leads (ADR 182), asked at each tick, so that
  // another takes over within a tick when it stops.
  const leadership = database.leadership();
  // The leader that stops lets the lead go, then wakes the others: one takes it, and runs the sweeps, now (ADR 221).
  app.fastify.addHook('onClose', async () => {
    if (await leadership.close()) await wakeUps.wake('leader');
  });
  const recover = () =>
    durable.recover().catch(error => logger.error('The stored commands could not be recovered', error));
  const tick = () => {
    void leadership.leads().then(leads => {
      if (leads) sweep();
      // The commands whose process stopped are run again by whichever process sees them first: each takes its own (ADR 219).
      void recover();
    });
  };
  const jobs = setInterval(tick, jobsIntervalSeconds * 1000);
  const sweep = () => {
    for (const command of [
      ExpireBookingRequestsCommandEvent.set({}),
      LapseUnpaidBookingsCommandEvent.set({}),
      RemindPaymentsCommandEvent.set({}),
      SendArrivalInstructionsCommandEvent.set({}),
      PresumeArrivalsCommandEvent.set({}),
      RequestOwedRefundsCommandEvent.set({}),
      RequestOwedPayoutsCommandEvent.set({}),
      SyncOutsideCalendarsCommandEvent.set({}),
      EraseOutsideGuestsCommandEvent.set({}),
      HoldDepositsCommandEvent.set({}),
      ReleaseDepositsCommandEvent.set({}),
      RewriteListingPhotosCommandEvent.set({}),
      RecoverStalledApprovalsCommandEvent.set({}),
      SweepFeatureReservationsCommandEvent.set({}),
      VoiceVisitGuidesCommandEvent.set({}),
      RemindVisitsCommandEvent.set({}),
    ]) {
      app.getEventBus().publish(command, app.executionContext('jobs'));
    }
    // The limits' windows that have passed are forgotten (ADR 159): a key counted again opens a new one anyway.
    rateLimitCounts
      .forgetPast()
      .catch(error => logger.error('The passed rate-limit windows could not be forgotten', error));
  };
  jobs.unref();
  app.fastify.addHook('onClose', async () => clearInterval(jobs));
  // What another process wakes this one for, it does now rather than at its next tick (ADR 221): the commands it gave back as it
  // stopped are taken, and the lead it let go is asked for. Closed first, so that a process stopping answers no wake-up.
  wakeUps.on('commands', () => void recover());
  wakeUps.on('leader', tick);
  app.fastify.addHook('onClose', async () => wakeUps.close());

  // The scheduled sender offers the owed notices to the outside service, one round per tick. A round that is still
  // running is not doubled: a notice is offered again only after its attempt has ended (docs/adr/0012-a-booking-owes-its-host-one-notice-sent-until-accepted.md).
  if (reactions && delivery) {
    let delivering = false;
    // The owed notices are offered by the process that leads (ADR 182): two would offer the same notice twice.
    const deliver = setInterval(() => {
      if (delivering) return;
      delivering = true;
      leadership
        .leads()
        .then(leads => (leads ? delivery.deliverOwed(app.executionContext('notices')) : undefined))
        .catch(error => logger.error('Notices could not be delivered', error))
        .finally(() => {
          delivering = false;
        });
    }, NOTICE_DELIVERY_MS);
    deliver.unref();
    app.fastify.addHook('onClose', async () => clearInterval(deliver));
  }
  // What a previous run made durable and did not publish goes out now (ADR 24): the entries the
  // database holds as pending. The context is one a request would get, with a unit of work of its
  // own, so that each reaction it delivers runs in a transaction of its own.
  await relayOutbox(new PostgresOutbox(database), app.getEventBus(), app.executionContext('startup'));
  // And the commands a stopped process accepted and did not decide are run again, now that every handler is subscribed (ADR 219).
  await recover();
  // From now on, this process hears what the others wake it for (ADR 221).
  await wakeUps.listen();
  // The demo accounts the configuration names are marked now, as the sweeps' commands are sent: as nobody, in a context of its own.
  // Its outcome is logged; nothing in it stops the start.
  const emails = demoEmails
    .split(',')
    .map(email => email.trim())
    .filter(Boolean);
  if (emails.length) {
    const marking = await awaitOperation(
      app.getEventBus().publish(MarkDemoAccountsCommandEvent.set({ emails }), app.executionContext('startup')),
    );
    if (marking.status === OperationStatus.SUCCESS)
      logger.info('DEMO_EMAILS marked', maskedMarking(marking.result?.data));
    else logger.error('DEMO_EMAILS could not be marked', marking.result?.error);
  }
  // The test accounts the configuration names (ADR 212), the same way.
  const testers = testerEmails
    .split(',')
    .map(email => email.trim())
    .filter(Boolean);
  if (testers.length) {
    const marking = await awaitOperation(
      app
        .getEventBus()
        .publish(MarkTesterAccountsCommandEvent.set({ emails: testers }), app.executionContext('startup')),
    );
    if (marking.status === OperationStatus.SUCCESS)
      logger.info('TESTER_EMAILS marked', maskedMarking(marking.result?.data));
    else logger.error('TESTER_EMAILS could not be marked', marking.result?.error);
  }
  // The accounts made before the welcome stamp are given it now, dated today, as a real stamp is (ADR 145). Nothing in it stops the start.
  const welcoming = await awaitOperation(
    app.getEventBus().publish(WelcomeAccountsCommandEvent.set({}), app.executionContext('startup')),
  );
  if (welcoming.status === OperationStatus.SUCCESS) {
    const { welcomed } = welcoming.result?.data as { welcomed: string[] };
    if (welcomed.length) logger.info('Welcome stamps given', { accounts: welcomed.length });
  } else logger.error('Welcome stamps could not be given', welcoming.result?.error);
  return app;
}

/** How long a stop waits for the write transactions under way to end before it closes the database (ADR 200). */
const WRITE_DRAIN_MS = 10_000;

/** The roads' service for driving, cycling and walking, the timetables' for public transport (ADR 176, ADR 177). */
function travelTimesOf(roads: ITravelTimes, timetables: ITravelTimes): ITravelTimes {
  return new TravelTimesByMode({ driving: roads, cycling: roads, walking: roads, transit: timetables });
}

/**
 * The write locks the environment asks for (ADR 217, ADR 218): `global` unless `WRITE_LOCKS=resources`; any other value is refused at
 * the start.
 */
export function writeLocksOf(env: Record<string, string | undefined>): WriteLocks {
  const asked = env.WRITE_LOCKS ?? 'global';
  if (asked !== 'global' && asked !== 'resources') throw new Error(`WRITE_LOCKS is global or resources, not ${asked}`);
  return asked;
}
