import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { RotateCalendarLinkCommandEvent } from '@Contexts/Booking/Application/Commands/RotateCalendarLink/RotateCalendarLinkCommandEvent';
import { RotateCalendarLinkCommandHandler } from '@Contexts/Booking/Application/Commands/RotateCalendarLink/RotateCalendarLinkCommandHandler';
import { GetCalendarLinkQueryHandler } from '@Contexts/Booking/Application/Queries/GetCalendarLink/GetCalendarLinkQueryHandler';
import { ExportCalendarQueryHandler } from '@Contexts/Booking/Application/Queries/ExportCalendar/ExportCalendarQueryHandler';
import { ICalendarLinkSecrets } from '@Contexts/Booking/Application/Ports/ICalendarLinkSecrets';
import { PostgresCalendarExports } from '@Contexts/Booking/Infrastructure/PostgresCalendarExports';
import { RandomCalendarLinkSecrets } from '@Contexts/Booking/Infrastructure/RandomCalendarLinkSecrets';
import { LinkOutsideCalendarsCommandEvent } from '@Contexts/Booking/Application/Commands/LinkOutsideCalendars/LinkOutsideCalendarsCommandEvent';
import { LinkOutsideCalendarsCommandHandler } from '@Contexts/Booking/Application/Commands/LinkOutsideCalendars/LinkOutsideCalendarsCommandHandler';
import { SyncOutsideCalendarsCommandEvent } from '@Contexts/Booking/Application/Commands/SyncOutsideCalendars/SyncOutsideCalendarsCommandEvent';
import { SyncOutsideCalendarsCommandHandler } from '@Contexts/Booking/Application/Commands/SyncOutsideCalendars/SyncOutsideCalendarsCommandHandler';
import { GetImportedCalendarsQueryHandler } from '@Contexts/Booking/Application/Queries/GetImportedCalendars/GetImportedCalendarsQueryHandler';
import { GetCalendarConflictsQueryHandler } from '@Contexts/Booking/Application/Queries/GetCalendarConflicts/GetCalendarConflictsQueryHandler';
import { CalendarConflictFoundHandler } from '@Contexts/Booking/Application/Events/CalendarConflictFoundHandler';
import {
  CalendarConflictFoundEvent,
  OutsideCalendarAnsweringAgainEvent,
  OutsideCalendarStoppedAnsweringEvent,
} from '@Contexts/Booking/Domain/Calendar/CalendarEvents';
import { OutsideCalendarStoppedAnsweringHandler } from '@Contexts/Booking/Application/Events/OutsideCalendarStoppedAnsweringHandler';
import { OutsideCalendarAnsweringAgainHandler } from '@Contexts/Booking/Application/Events/OutsideCalendarAnsweringAgainHandler';
import { IOutsideCalendars } from '@Contexts/Booking/Application/Ports/IOutsideCalendars';
import { HttpOutsideCalendars } from '@Contexts/Booking/Infrastructure/HttpOutsideCalendars';
import { NoTravelTimes } from '@Contexts/Booking/Infrastructure/NoTravelTimes';
import { ITravelTimes } from '@Contexts/Booking/Application/Ports/ITravelTimes';

import { AcceptBookingRequestCommandEvent } from '@Contexts/Booking/Application/Commands/AcceptBookingRequest/AcceptBookingRequestCommandEvent';
import { AcceptBookingRequestCommandHandler } from '@Contexts/Booking/Application/Commands/AcceptBookingRequest/AcceptBookingRequestCommandHandler';
import { BookStayCommandEvent } from '@Contexts/Booking/Application/Commands/BookStay/BookStayCommandEvent';
import { CancelBookingCommandEvent } from '@Contexts/Booking/Application/Commands/CancelBooking/CancelBookingCommandEvent';
import { CancelBookingCommandHandler } from '@Contexts/Booking/Application/Commands/CancelBooking/CancelBookingCommandHandler';
import { ChangeBookingDatesCommandEvent } from '@Contexts/Booking/Application/Commands/ChangeBookingDates/ChangeBookingDatesCommandEvent';
import { DateChange } from '@Contexts/Booking/Application/DateChange';
import { ChangeBookingDatesCommandHandler } from '@Contexts/Booking/Application/Commands/ChangeBookingDates/ChangeBookingDatesCommandHandler';
import { BookStayCommandHandler } from '@Contexts/Booking/Application/Commands/BookStay/BookStayCommandHandler';
import { BlockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNights/BlockNightsCommandEvent';
import { BlockNightsCommandHandler } from '@Contexts/Booking/Application/Commands/BlockNights/BlockNightsCommandHandler';
import { BlockNightsInListingsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNightsInListings/BlockNightsInListingsCommandEvent';
import { BlockNightsInListingsCommandHandler } from '@Contexts/Booking/Application/Commands/BlockNightsInListings/BlockNightsInListingsCommandHandler';
import { DeclineBookingRequestCommandEvent } from '@Contexts/Booking/Application/Commands/DeclineBookingRequest/DeclineBookingRequestCommandEvent';
import { DeclineBookingRequestCommandHandler } from '@Contexts/Booking/Application/Commands/DeclineBookingRequest/DeclineBookingRequestCommandHandler';
import { ExpireBookingRequestsCommandEvent } from '@Contexts/Booking/Application/Commands/ExpireBookingRequests/ExpireBookingRequestsCommandEvent';
import { ExpireBookingRequestsCommandHandler } from '@Contexts/Booking/Application/Commands/ExpireBookingRequests/ExpireBookingRequestsCommandHandler';
import { HoldNightsCommandEvent } from '@Contexts/Booking/Application/Commands/HoldNights/HoldNightsCommandEvent';
import { HoldNightsCommandHandler } from '@Contexts/Booking/Application/Commands/HoldNights/HoldNightsCommandHandler';
import { HoldNightsTogetherCommandEvent } from '@Contexts/Booking/Application/Commands/HoldNightsTogether/HoldNightsTogetherCommandEvent';
import { HoldNightsTogetherCommandHandler } from '@Contexts/Booking/Application/Commands/HoldNightsTogether/HoldNightsTogetherCommandHandler';
import { ReleaseHoldCommandEvent } from '@Contexts/Booking/Application/Commands/ReleaseHold/ReleaseHoldCommandEvent';
import { ReleaseHoldCommandHandler } from '@Contexts/Booking/Application/Commands/ReleaseHold/ReleaseHoldCommandHandler';
import { GetMyHoldsQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyHolds/GetMyHoldsQueryHandler';
import { PostgresHoldQueries } from '@Contexts/Booking/Infrastructure/PostgresHoldQueries';
import { PostgresHolds } from '@Contexts/Booking/Infrastructure/PostgresHolds';
import { QuoteStayCommandEvent } from '@Contexts/Booking/Application/Commands/QuoteStay/QuoteStayCommandEvent';
import { QuoteStayCommandHandler } from '@Contexts/Booking/Application/Commands/QuoteStay/QuoteStayCommandHandler';
import { UnblockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/UnblockNights/UnblockNightsCommandEvent';
import { UnblockNightsCommandHandler } from '@Contexts/Booking/Application/Commands/UnblockNights/UnblockNightsCommandHandler';
import { IContactDetails } from '@Contexts/Booking/Application/Ports/IContactDetails';
import { IHosts } from '@Contexts/Booking/Application/Ports/IHosts';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { IListingRatings } from '@Contexts/Booking/Application/Ports/IListingRatings';
import { IExchangeRates } from '@Contexts/Booking/Application/Ports/IExchangeRates';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IStayPrices } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { IOpenAccounts } from '@Contexts/Booking/Application/Ports/IOpenAccounts';
import { ITravellers } from '@Contexts/Booking/Application/Ports/ITravellers';
import { ITermsAcceptances } from '@Contexts/Booking/Application/Ports/ITermsAcceptances';
import { IApprovals } from '@Contexts/Booking/Application/Ports/IApprovals';
import { ICityNightCaps } from '@Contexts/Booking/Application/Ports/ICityNightCaps';
import { BookingConfirmedHandler } from '@Contexts/Booking/Application/Events/BookingConfirmedHandler';
import { BookingRequestedHandler } from '@Contexts/Booking/Application/Events/BookingRequestedHandler';
import {
  ArrivalConfirmedEvent,
  ArrivalInstructionsDueEvent,
  ArrivalPresumedEvent,
  BookingCancelledEvent,
  BookingMarkedPaidEvent,
  BookingConfirmedEvent,
  BookingDatesChangedEvent,
  BookingLapsedEvent,
  PaymentReminderDueEvent,
  BookingRequestAcceptedEvent,
  BookingDeclinedEvent,
  BookingRequestExpiredEvent,
  BookingRequestWithdrawnEvent,
  BookingRequestedEvent,
} from '@Contexts/Booking/Domain/Booking/BookingEvents';
import { BookingAcceptedHandler } from '@Contexts/Booking/Application/Events/BookingAcceptedHandler';
import { BookingDeclinedHandler } from '@Contexts/Booking/Application/Events/BookingDeclinedHandler';
import { BookingRequestExpiredHandler } from '@Contexts/Booking/Application/Events/BookingRequestExpiredHandler';
import { BookingRequestWithdrawnHandler } from '@Contexts/Booking/Application/Events/BookingRequestWithdrawnHandler';
import { BookingCancelledHandler } from '@Contexts/Booking/Application/Events/BookingCancelledHandler';
import { BookingDatesChangedHandler } from '@Contexts/Booking/Application/Events/BookingDatesChangedHandler';
import { BookingPaidIntegrationEventHandler } from '@Contexts/Booking/Application/Events/BookingPaidIntegrationEventHandler';
import { BookingLapsedHandler } from '@Contexts/Booking/Application/Events/BookingLapsedHandler';
import { RemindPaymentsCommandEvent } from '@Contexts/Booking/Application/Commands/RemindPayments/RemindPaymentsCommandEvent';
import { RemindPaymentsCommandHandler } from '@Contexts/Booking/Application/Commands/RemindPayments/RemindPaymentsCommandHandler';
import { LapseUnpaidBookingsCommandEvent } from '@Contexts/Booking/Application/Commands/LapseUnpaidBookings/LapseUnpaidBookingsCommandEvent';
import { LapseUnpaidBookingsCommandHandler } from '@Contexts/Booking/Application/Commands/LapseUnpaidBookings/LapseUnpaidBookingsCommandHandler';
import {
  BookingDeclaredPaidIntegrationEvent,
  BookingPaidIntegrationEvent,
  TransferContestedIntegrationEvent,
  TransferProofSentIntegrationEvent,
  BookingPaymentStartedIntegrationEvent,
  BookingPaymentFailedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';
import { TransferProofSentIntegrationEventHandler } from '@Contexts/Booking/Application/Events/TransferProofSentIntegrationEventHandler';
import { BookingPaymentStartedIntegrationEventHandler } from '@Contexts/Booking/Application/Events/BookingPaymentStartedIntegrationEventHandler';
import { BookingPaymentFailedIntegrationEventHandler } from '@Contexts/Booking/Application/Events/BookingPaymentFailedIntegrationEventHandler';
import { TransferContestedIntegrationEventHandler } from '@Contexts/Booking/Application/Events/TransferContestedIntegrationEventHandler';
import { BookingDeclaredPaidIntegrationEventHandler } from '@Contexts/Booking/Application/Events/BookingDeclaredPaidIntegrationEventHandler';
import { AccountClosedIntegrationEventHandler } from '@Contexts/Booking/Application/Events/AccountClosedIntegrationEventHandler';
import {
  AccountClosedIntegrationEvent,
  AccountReinstatedIntegrationEvent,
  AccountSuspendedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';
import {
  AccountMarkedAsDemoIntegrationEvent,
  AccountUnmarkedAsDemoIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/AccountDemoIntegrationEvents';
import {
  AccountMarkedAsTesterIntegrationEvent,
  AccountUnmarkedAsTesterIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/AccountTesterIntegrationEvents';
import { AccountSuspendedIntegrationEventHandler } from '@Contexts/Booking/Application/Events/AccountSuspendedIntegrationEventHandler';
import { AccountReinstatedIntegrationEventHandler } from '@Contexts/Booking/Application/Events/AccountReinstatedIntegrationEventHandler';
import { UnitsBlockedIntegrationEventHandler } from '@Contexts/Booking/Application/Events/UnitsBlockedIntegrationEventHandler';
import { UnitsBlockedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';
import { SetNightRestrictionsCommandEvent } from '@Contexts/Booking/Application/Commands/SetNightRestrictions/SetNightRestrictionsCommandEvent';
import { SetNightRestrictionsCommandHandler } from '@Contexts/Booking/Application/Commands/SetNightRestrictions/SetNightRestrictionsCommandHandler';
import { RoomTypeRestrictionsSetIntegrationEventHandler } from '@Contexts/Booking/Application/Events/RoomTypeRestrictionsSetIntegrationEventHandler';
import { UnitsClosedByChannelIntegrationEventHandler } from '@Contexts/Booking/Application/Events/UnitsClosedByChannelIntegrationEventHandler';
import { UnitsOpenedByChannelIntegrationEventHandler } from '@Contexts/Booking/Application/Events/UnitsOpenedByChannelIntegrationEventHandler';
import {
  RoomTypeRestrictionsSetIntegrationEvent,
  UnitsClosedByChannelIntegrationEvent,
  UnitsOpenedByChannelIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/RoomTypeIntegrationEvents';
import { ISuspendedHosts } from '@Contexts/Booking/Application/Ports/ISuspendedHosts';
import { PostgresSuspendedHosts } from '@Contexts/Booking/Infrastructure/PostgresSuspendedHosts';
import { IDemoHosts } from '@Contexts/Booking/Application/Ports/IDemoHosts';
import { PostgresDemoHosts } from '@Contexts/Booking/Infrastructure/PostgresDemoHosts';
import { ITesters } from '@Contexts/Booking/Application/Ports/ITesters';
import { PostgresTesters } from '@Contexts/Booking/Infrastructure/PostgresTesters';
import { AccountMarkedAsTesterIntegrationEventHandler } from '@Contexts/Booking/Application/Events/AccountMarkedAsTesterIntegrationEventHandler';
import { AccountUnmarkedAsTesterIntegrationEventHandler } from '@Contexts/Booking/Application/Events/AccountUnmarkedAsTesterIntegrationEventHandler';
import { AccountMarkedAsDemoIntegrationEventHandler } from '@Contexts/Booking/Application/Events/AccountMarkedAsDemoIntegrationEventHandler';
import { AccountUnmarkedAsDemoIntegrationEventHandler } from '@Contexts/Booking/Application/Events/AccountUnmarkedAsDemoIntegrationEventHandler';
import { IPaymentStatus } from '@Contexts/Booking/Application/Ports/IPaymentStatus';
import { ITravellerCards } from '@Contexts/Booking/Application/Ports/ITravellerCards';
import { GetDateChangePreviewQueryHandler } from '@Contexts/Booking/Application/Queries/GetDateChangePreview/GetDateChangePreviewQueryHandler';
import { GetBookingQueryHandler } from '@Contexts/Booking/Application/Queries/GetBooking/GetBookingQueryHandler';
import { GetBookingHistoryQueryHandler } from '@Contexts/Booking/Application/Queries/GetBookingHistory/GetBookingHistoryQueryHandler';
import { GetArrivalInstructionsQueryHandler } from '@Contexts/Booking/Application/Queries/GetArrivalInstructions/GetArrivalInstructionsQueryHandler';
import { ConfirmArrivalCommandEvent } from '@Contexts/Booking/Application/Commands/ConfirmArrival/ConfirmArrivalCommandEvent';
import { ConfirmArrivalCommandHandler } from '@Contexts/Booking/Application/Commands/ConfirmArrival/ConfirmArrivalCommandHandler';
import { SendArrivalInstructionsCommandEvent } from '@Contexts/Booking/Application/Commands/SendArrivalInstructions/SendArrivalInstructionsCommandEvent';
import { SendArrivalInstructionsCommandHandler } from '@Contexts/Booking/Application/Commands/SendArrivalInstructions/SendArrivalInstructionsCommandHandler';
import { PresumeArrivalsCommandEvent } from '@Contexts/Booking/Application/Commands/PresumeArrivals/PresumeArrivalsCommandEvent';
import { PresumeArrivalsCommandHandler } from '@Contexts/Booking/Application/Commands/PresumeArrivals/PresumeArrivalsCommandHandler';
import { StayPaidHandler } from '@Contexts/Booking/Application/Events/StayPaidHandler';
import { PaymentReminderDueHandler } from '@Contexts/Booking/Application/Events/PaymentReminderDueHandler';
import { ArrivalInstructionsDueHandler } from '@Contexts/Booking/Application/Events/ArrivalInstructionsDueHandler';
import { ArrivalConfirmedHandler } from '@Contexts/Booking/Application/Events/ArrivalConfirmedHandler';
import { ArrivalPresumedHandler } from '@Contexts/Booking/Application/Events/ArrivalPresumedHandler';
import { GetListingBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetListingBookings/GetListingBookingsQueryHandler';
import { GetMyBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyBookings/GetMyBookingsQueryHandler';
import { GetHostBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetHostBookings/GetHostBookingsQueryHandler';
import { GetHostDayQueryHandler } from '@Contexts/Booking/Application/Queries/GetHostDay/GetHostDayQueryHandler';
import { GetHostOccupancyQueryHandler } from '@Contexts/Booking/Application/Queries/GetHostOccupancy/GetHostOccupancyQueryHandler';
import { GetBookingSourcesQueryHandler } from '@Contexts/Booking/Application/Queries/GetBookingSources/GetBookingSourcesQueryHandler';
import { GetCalendarQueryHandler } from '@Contexts/Booking/Application/Queries/GetCalendar/GetCalendarQueryHandler';
import { GetNightsBookedQueryHandler } from '@Contexts/Booking/Application/Queries/GetNightsBooked/GetNightsBookedQueryHandler';
import { GetQuoteQueryHandler } from '@Contexts/Booking/Application/Queries/GetQuote/GetQuoteQueryHandler';
import { GetStayPriceQueryHandler } from '@Contexts/Booking/Application/Queries/GetStayPrice/GetStayPriceQueryHandler';
import { GetMyQuotesQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyQuotes/GetMyQuotesQueryHandler';
import { GetBookingConditionsQueryHandler } from '@Contexts/Booking/Application/Queries/GetBookingConditions/GetBookingConditionsQueryHandler';
import { GetListingIndexQueryHandler } from '@Contexts/Booking/Application/Queries/GetListingIndex/GetListingIndexQueryHandler';
import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries/SearchListings/SearchListingsQueryHandler';
import { PostgresBookingQueries } from '@Contexts/Booking/Infrastructure/PostgresBookingQueries';
import { PostgresBookings } from '@Contexts/Booking/Infrastructure/PostgresBookings';
import { CalendarsOfListings } from '@Contexts/Booking/Infrastructure/CalendarsOfListings';
import { PostgresListingCalendars } from '@Contexts/Booking/Infrastructure/PostgresListingCalendars';
import { PostgresQuoteQueries } from '@Contexts/Booking/Infrastructure/PostgresQuoteQueries';
import { PostgresQuotes } from '@Contexts/Booking/Infrastructure/PostgresQuotes';
import { Clock } from '@SharedKernel/Application/Clock';
import { ApprovalGrantedIntegrationEventHandler } from '@Contexts/Booking/Application/Events/ApprovalGrantedIntegrationEventHandler';
import { ApprovalGrantedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ApprovalIntegrationEvents';
import { RecordOutsideStayCommandEvent } from '@Contexts/Booking/Application/Commands/RecordOutsideStay/RecordOutsideStayCommandEvent';
import { RecordOutsideStayCommandHandler } from '@Contexts/Booking/Application/Commands/RecordOutsideStay/RecordOutsideStayCommandHandler';
import { CompleteOutsideStayCommandEvent } from '@Contexts/Booking/Application/Commands/CompleteOutsideStay/CompleteOutsideStayCommandEvent';
import { CompleteOutsideStayCommandHandler } from '@Contexts/Booking/Application/Commands/CompleteOutsideStay/CompleteOutsideStayCommandHandler';
import { CancelOutsideStayCommandEvent } from '@Contexts/Booking/Application/Commands/CancelOutsideStay/CancelOutsideStayCommandEvent';
import { CancelOutsideStayCommandHandler } from '@Contexts/Booking/Application/Commands/CancelOutsideStay/CancelOutsideStayCommandHandler';
import { SetChannelTouristTaxCommandEvent } from '@Contexts/Booking/Application/Commands/SetChannelTouristTax/SetChannelTouristTaxCommandEvent';
import { SetChannelTouristTaxCommandHandler } from '@Contexts/Booking/Application/Commands/SetChannelTouristTax/SetChannelTouristTaxCommandHandler';
import { EraseOutsideGuestsCommandEvent } from '@Contexts/Booking/Application/Commands/EraseOutsideGuests/EraseOutsideGuestsCommandEvent';
import { EraseOutsideGuestsCommandHandler } from '@Contexts/Booking/Application/Commands/EraseOutsideGuests/EraseOutsideGuestsCommandHandler';
import { ImportedNightsBlockedHandler } from '@Contexts/Booking/Application/Events/ImportedNightsBlockedHandler';
import { ImportedNightsReleasedHandler } from '@Contexts/Booking/Application/Events/ImportedNightsReleasedHandler';
import { GetOutsideStaysQueryHandler } from '@Contexts/Booking/Application/Queries/GetOutsideStays/GetOutsideStaysQueryHandler';
import { GetOutsideEarningsQueryHandler } from '@Contexts/Booking/Application/Queries/GetOutsideEarnings/GetOutsideEarningsQueryHandler';
import { GetTouristTaxToDeclareQueryHandler } from '@Contexts/Booking/Application/Queries/GetTouristTaxToDeclare/GetTouristTaxToDeclareQueryHandler';
import { GetChannelTouristTaxesQueryHandler } from '@Contexts/Booking/Application/Queries/GetChannelTouristTaxes/GetChannelTouristTaxesQueryHandler';
import { ICityTouristTaxes } from '@Contexts/Booking/Application/Ports/ICityTouristTaxes';
import { PostgresOutsideStays } from '@Contexts/Booking/Infrastructure/PostgresOutsideStays';
import { PostgresHostChannels } from '@Contexts/Booking/Infrastructure/PostgresHostChannels';
import { PostgresPromotionCodeMisses } from '@Contexts/Booking/Infrastructure/PostgresPromotionCodeMisses';
import {
  ImportedNightsBlockedEvent,
  ImportedNightsReleasedEvent,
} from '@Contexts/Booking/Domain/Calendar/CalendarEvents';

/**
 * The Booking context, wired to the database the application keeps its state in, to the terms of the listings it asks
 * Listings for (ADR 4), and to Accounts' answer on who is a traveller (ADR 6). The calendars of the listings are kept
 * here, one per listing (ADR 5); the search and the calendar's reads answer from them, and the host's commands change
 * them, and so do the bookings, which take the nights (ADR 7). A quote is given from the listing's terms as they are then, and is valid for `quoteTtlSeconds` (ADR 6).
 * A booking at a listing in request mode is a request that holds its nights until its host accepts or declines it, or until
 * it expires after `requestTtlSeconds`; the sweep expires those nobody decided (docs/adr/0008-requests-hold-their-nights-until-decided.md).
 * A booking's history is kept with the booking, and each party reads the other's email through `contacts` once it is
 * confirmed (docs/adr/0010-a-booking-keeps-its-history-and-reads-contacts-from-accounts.md).
 * A new confirmed stay or request is announced to the other contexts in Booking's own words, as an integration event; the
 * Notifications context tells the host of it (docs/adr/0012-a-booking-owes-its-host-one-notice-sent-until-accepted.md).
 * A traveller holds nights for `holdTtlSeconds`: the calendar takes them for everyone but the traveller, and a booking of
 * theirs that shares a night uses the hold up (docs/adr/0023-a-hold-takes-its-nights-for-everyone-but-its-traveller.md).
 * A booking's conditions are kept as versions, one for each change of dates, and a traveller lists their quotes with whether each is still valid
 * (docs/adr/0028-a-booking-keeps-each-version-of-its-conditions-and-a-traveller-lists-their-quotes.md).
 * A confirmed booking owes its payment by `paymentTtlSeconds` (ADR 34), decided here at confirmation; a sweep lapses the bookings not paid
 * by then, with nobody acting, and frees their nights (docs/adr/0034-an-unpaid-booking-lapses-and-a-late-payment-is-refunded.md). A request
 * its host accepts owes it by `acceptedPaymentTtlSeconds` instead: its traveller is not on the page when it is confirmed (ADR 120).
 * A sweep reminds the traveller of a booking not paid yet `paymentReminderSeconds` before its deadline, once, and the host is told
 * of a lapse (the payment-deadline storm).
 * A host's dashboard reads the bookings of all their listings and each listing's occupancy over a range of nights; who is
 * a host is asked of Accounts through `hosts`, and the listings come through `listingTerms` (docs/adr/0024-a-host-reads-the-bookings-and-occupancy-of-their-listings.md).
 * Booking keeps the hosts an administrator suspended, from Accounts' words (request 66): their listings leave search and cannot be quoted,
 * held or booked, and each confirmed stay of theirs still to come is cancelled by the platform, refunded in full and told to its traveller.
 * It keeps the hosts an administrator marked as demo accounts the same way, from Accounts' words: their listings stay in search, marked
 * as examples, and are refused to a quote, a hold and a booking (`ExampleListing`); the price of a stay is still read.
 * A city may cap the nights a listing is let in a calendar year (feature 93): `nightCaps` answers the cap from Regulations, and a confirmed stay,
 * an accepted request or a change of dates that would pass it is refused, inside the listing's calendar transaction.
 * A listing follows up to 10 outside calendars (feature 96): the sweep fetches each over HTTP through `outsideCalendars`, and the
 * calendar blocks the nights their events hold, kept apart from the host's own blocks (docs/adr/0094-a-listing-s-calendar-follows-outside-calendars-its-imported-nights-kept-apart-from-the-host-s.md).
 * An imported event that shares a night with a confirmed booking is a conflict (feature 97): the sweep recognises it, the booking stands,
 * and CalendarConflictFound tells Notifications of it once per calendar, event and booking (docs/adr/0095-an-imported-event-on-booked-nights-leaves-the-booking-standing-and-the-host-is-told-once.md).
 * A few units of a Hotels room type blocked by their type block each unit listing's calendar here, as its host would (the hotels storm).
 * A stay taken elsewhere (the outside-stays storm) is born from each event an outside calendar holds, through the policies on the imported
 * nights, or recorded by hand on free nights the calendar takes; its nights count in the city's cap, and its host completes it. The tax to
 * declare reads each city's rate through `touristTaxes`, from Regulations; a sweep erases a guest's name three years after the stay ended.
 */
export function bookingWiring(
  database: PostgresDatabase,
  listingTerms: IListingTerms,
  travellers: ITravellers,
  contacts: IContactDetails,
  hosts: IHosts,
  openAccounts: IOpenAccounts,
  collaborators: ICollaborators,
  payments: IPaymentStatus,
  stayPrices: IStayPrices,
  quoteTtlSeconds: number,
  requestTtlSeconds: number,
  holdTtlSeconds: number,
  paymentTtlSeconds: number,
  acceptedPaymentTtlSeconds: number,
  paymentReminderSeconds: number,
  ratings: IListingRatings,
  clock: Clock,
  exchangeRates: IExchangeRates,
  nightCaps: ICityNightCaps,
  termsAcceptances: ITermsAcceptances,
  approvals: IApprovals,
  cards: ITravellerCards,
  touristTaxes: ICityTouristTaxes,
  outsideCalendars: IOutsideCalendars = new HttpOutsideCalendars(),
  travelTimes: ITravelTimes = new NoTravelTimes(),
): Module {
  if (!Number.isInteger(quoteTtlSeconds) || quoteTtlSeconds < 1) {
    throw new Error('QUOTE_TTL_SECONDS is a whole number of seconds, 1 or more');
  }
  if (!Number.isInteger(requestTtlSeconds) || requestTtlSeconds < 1) {
    throw new Error('BOOKING_REQUEST_TTL_SECONDS is a whole number of seconds, 1 or more');
  }

  if (!Number.isInteger(holdTtlSeconds) || holdTtlSeconds < 1) {
    throw new Error('HOLD_TTL_SECONDS is a whole number of seconds, 1 or more');
  }

  if (!Number.isInteger(paymentTtlSeconds) || paymentTtlSeconds < 1) {
    throw new Error('PAYMENT_TTL_SECONDS is a whole number of seconds, 1 or more');
  }
  if (!Number.isInteger(acceptedPaymentTtlSeconds) || acceptedPaymentTtlSeconds < 1) {
    throw new Error('ACCEPTED_PAYMENT_TTL_SECONDS is a whole number of seconds, 1 or more');
  }
  if (!Number.isInteger(paymentReminderSeconds) || paymentReminderSeconds < 1) {
    throw new Error('PAYMENT_REMINDER_SECONDS is a whole number of seconds, 1 or more');
  }

  const calendars = new PostgresListingCalendars(database);
  const holds = new PostgresHolds(database);
  const quotes = new PostgresQuotes(database);
  const bookings = new PostgresBookings(database);
  const bookingQueries = new PostgresBookingQueries(database, clock);
  const quoteQueries = new PostgresQuoteQueries(database);
  const suspended: ISuspendedHosts = new PostgresSuspendedHosts(database);
  const demoHosts: IDemoHosts = new PostgresDemoHosts(database);
  // The test accounts (ADR 212), kept from Accounts' words the same way.
  const testers: ITesters = new PostgresTesters(database);
  const calendarExports = new PostgresCalendarExports(database);
  const linkSecrets: ICalendarLinkSecrets = new RandomCalendarLinkSecrets();
  const outsideStays = new PostgresOutsideStays(database);
  const hostChannels = new PostgresHostChannels(database);
  /**
   * The wrong promotion codes of the day, shared by the quote and the price, so one is no way around the other (ADR 156), kept in the
   * database outside the refused quote's transaction, for every instance and across a restart (ADR 159).
   */
  const codeMisses = new PostgresPromotionCodeMisses(database);
  /** What a change of dates reads, for the command and for its preview alike (ADR 100). */
  const dateChange = new DateChange({
    listings: listingTerms,
    calendars,
    stayPrices,
    payments,
    nightCaps,
    quoteTtlSeconds,
  });

  return new Module({
    name: 'Booking',
    commands: [
      {
        event: BlockNightsCommandEvent,
        handlers: [new BlockNightsCommandHandler(listingTerms, calendars, collaborators, clock)],
      },
      {
        event: SetNightRestrictionsCommandEvent,
        handlers: [new SetNightRestrictionsCommandHandler(listingTerms, calendars, collaborators, clock)],
      },
      {
        event: BlockNightsInListingsCommandEvent,
        handlers: [new BlockNightsInListingsCommandHandler(listingTerms, calendars, clock)],
      },
      {
        event: UnblockNightsCommandEvent,
        handlers: [new UnblockNightsCommandHandler(listingTerms, calendars, collaborators)],
      },
      {
        event: QuoteStayCommandEvent,
        handlers: [
          new QuoteStayCommandHandler(
            listingTerms,
            travellers,
            calendars,
            quotes,
            quoteTtlSeconds,
            stayPrices,
            suspended,
            demoHosts,
            clock,
            codeMisses,
            testers,
          ),
        ],
      },
      {
        event: BookStayCommandEvent,
        handlers: [
          new BookStayCommandHandler(
            listingTerms,
            quotes,
            calendars,
            bookings,
            holds,
            requestTtlSeconds,
            paymentTtlSeconds,
            stayPrices,
            suspended,
            demoHosts,
            nightCaps,
            clock,
            termsAcceptances,
            approvals,
            cards,
            testers,
            openAccounts,
          ),
        ],
      },
      {
        event: AcceptBookingRequestCommandEvent,
        handlers: [
          new AcceptBookingRequestCommandHandler(
            bookings,
            calendars,
            listingTerms,
            collaborators,
            acceptedPaymentTtlSeconds,
            nightCaps,
            clock,
            approvals,
          ),
        ],
      },
      {
        event: DeclineBookingRequestCommandEvent,
        handlers: [new DeclineBookingRequestCommandHandler(bookings, calendars, listingTerms, collaborators, clock)],
      },
      {
        event: CancelBookingCommandEvent,
        handlers: [new CancelBookingCommandHandler(bookings, calendars, listingTerms, collaborators, clock, approvals)],
      },
      {
        event: ChangeBookingDatesCommandEvent,
        handlers: [new ChangeBookingDatesCommandHandler(bookings, calendars, dateChange, approvals, clock)],
      },
      {
        event: HoldNightsCommandEvent,
        handlers: [
          new HoldNightsCommandHandler(
            listingTerms,
            travellers,
            calendars,
            holds,
            holdTtlSeconds,
            suspended,
            demoHosts,
            clock,
            testers,
          ),
        ],
      },
      {
        event: HoldNightsTogetherCommandEvent,
        handlers: [
          new HoldNightsTogetherCommandHandler(
            listingTerms,
            travellers,
            calendars,
            holds,
            holdTtlSeconds,
            suspended,
            demoHosts,
            clock,
            testers,
          ),
        ],
      },
      {
        event: RotateCalendarLinkCommandEvent,
        handlers: [new RotateCalendarLinkCommandHandler(listingTerms, calendars, collaborators, linkSecrets)],
      },
      {
        event: LinkOutsideCalendarsCommandEvent,
        handlers: [new LinkOutsideCalendarsCommandHandler(listingTerms, calendars, collaborators, clock)],
      },
      {
        event: SyncOutsideCalendarsCommandEvent,
        handlers: [new SyncOutsideCalendarsCommandHandler(calendars, outsideCalendars, clock)],
      },
      {
        event: ReleaseHoldCommandEvent,
        handlers: [new ReleaseHoldCommandHandler(holds, calendars, clock)],
      },
      {
        event: ExpireBookingRequestsCommandEvent,
        handlers: [new ExpireBookingRequestsCommandHandler(bookings, calendars, clock)],
      },
      {
        event: RemindPaymentsCommandEvent,
        handlers: [new RemindPaymentsCommandHandler(bookings, paymentReminderSeconds, clock)],
      },
      {
        event: LapseUnpaidBookingsCommandEvent,
        handlers: [new LapseUnpaidBookingsCommandHandler(bookings, calendars, clock)],
      },
      {
        event: ConfirmArrivalCommandEvent,
        handlers: [new ConfirmArrivalCommandHandler(bookings, listingTerms, clock, approvals)],
      },
      {
        event: SendArrivalInstructionsCommandEvent,
        handlers: [new SendArrivalInstructionsCommandHandler(bookings, listingTerms, clock)],
      },
      {
        event: PresumeArrivalsCommandEvent,
        handlers: [new PresumeArrivalsCommandHandler(bookings, listingTerms, clock)],
      },
      {
        event: RecordOutsideStayCommandEvent,
        handlers: [new RecordOutsideStayCommandHandler(listingTerms, calendars, outsideStays, collaborators, clock)],
      },
      {
        event: CompleteOutsideStayCommandEvent,
        handlers: [new CompleteOutsideStayCommandHandler(outsideStays, listingTerms, collaborators)],
      },
      {
        event: CancelOutsideStayCommandEvent,
        handlers: [new CancelOutsideStayCommandHandler(outsideStays, calendars, listingTerms, collaborators)],
      },
      {
        event: SetChannelTouristTaxCommandEvent,
        handlers: [new SetChannelTouristTaxCommandHandler(hostChannels, hosts)],
      },
      {
        event: EraseOutsideGuestsCommandEvent,
        handlers: [new EraseOutsideGuestsCommandHandler(outsideStays, clock)],
      },
    ],
    domainEvents: [
      {
        event: BookingConfirmedEvent,
        handlers: [new BookingConfirmedHandler(listingTerms)],
      },
      {
        event: BookingRequestedEvent,
        handlers: [new BookingRequestedHandler()],
      },
      {
        event: BookingRequestAcceptedEvent,
        handlers: [new BookingAcceptedHandler()],
      },
      {
        event: BookingDeclinedEvent,
        handlers: [new BookingDeclinedHandler()],
      },
      {
        event: BookingRequestExpiredEvent,
        handlers: [new BookingRequestExpiredHandler()],
      },
      {
        event: BookingRequestWithdrawnEvent,
        handlers: [new BookingRequestWithdrawnHandler()],
      },
      {
        event: BookingDatesChangedEvent,
        handlers: [new BookingDatesChangedHandler()],
      },
      {
        event: BookingLapsedEvent,
        handlers: [new BookingLapsedHandler()],
      },
      {
        event: BookingCancelledEvent,
        handlers: [new BookingCancelledHandler()],
      },
      {
        event: CalendarConflictFoundEvent,
        handlers: [new CalendarConflictFoundHandler()],
      },
      // A link six hours without a read, and its first read after, are told to the host by Notifications (calendar-sync-health).
      {
        event: OutsideCalendarStoppedAnsweringEvent,
        handlers: [new OutsideCalendarStoppedAnsweringHandler()],
      },
      {
        event: OutsideCalendarAnsweringAgainEvent,
        handlers: [new OutsideCalendarAnsweringAgainHandler()],
      },
      {
        event: BookingMarkedPaidEvent,
        handlers: [new StayPaidHandler(listingTerms)],
      },
      {
        event: PaymentReminderDueEvent,
        handlers: [new PaymentReminderDueHandler()],
      },
      {
        event: ArrivalInstructionsDueEvent,
        handlers: [new ArrivalInstructionsDueHandler()],
      },
      {
        event: ArrivalConfirmedEvent,
        handlers: [new ArrivalConfirmedHandler()],
      },
      {
        event: ArrivalPresumedEvent,
        handlers: [new ArrivalPresumedHandler()],
      },
      // Each event an outside calendar holds is a stay taken elsewhere, followed by its UID (the outside-stays storm).
      {
        event: ImportedNightsBlockedEvent,
        handlers: [new ImportedNightsBlockedHandler(calendars, outsideStays)],
      },
      {
        event: ImportedNightsReleasedEvent,
        handlers: [new ImportedNightsReleasedHandler(calendars, outsideStays, clock)],
      },
    ],
    integrationEvents: [
      {
        event: ApprovalGrantedIntegrationEvent,
        handlers: [new ApprovalGrantedIntegrationEventHandler(approvals, clock)],
      },
      {
        event: BookingPaidIntegrationEvent,
        handlers: [new BookingPaidIntegrationEventHandler(bookings, clock)],
      },
      {
        event: BookingDeclaredPaidIntegrationEvent,
        handlers: [new BookingDeclaredPaidIntegrationEventHandler(bookings, clock)],
      },
      {
        event: TransferProofSentIntegrationEvent,
        handlers: [new TransferProofSentIntegrationEventHandler(bookings, clock)],
      },
      {
        event: TransferContestedIntegrationEvent,
        handlers: [new TransferContestedIntegrationEventHandler(bookings, clock)],
      },
      {
        event: BookingPaymentStartedIntegrationEvent,
        handlers: [new BookingPaymentStartedIntegrationEventHandler(bookings, clock)],
      },
      {
        event: BookingPaymentFailedIntegrationEvent,
        handlers: [new BookingPaymentFailedIntegrationEventHandler(bookings, clock)],
      },
      {
        event: AccountClosedIntegrationEvent,
        handlers: [new AccountClosedIntegrationEventHandler(holds, calendars, clock, outsideStays)],
      },
      {
        event: AccountSuspendedIntegrationEvent,
        handlers: [new AccountSuspendedIntegrationEventHandler(bookings, calendars, suspended, clock)],
      },
      {
        event: AccountReinstatedIntegrationEvent,
        handlers: [new AccountReinstatedIntegrationEventHandler(suspended)],
      },
      {
        event: AccountMarkedAsDemoIntegrationEvent,
        handlers: [new AccountMarkedAsDemoIntegrationEventHandler(demoHosts)],
      },
      {
        event: AccountUnmarkedAsDemoIntegrationEvent,
        handlers: [new AccountUnmarkedAsDemoIntegrationEventHandler(demoHosts)],
      },
      {
        event: AccountMarkedAsTesterIntegrationEvent,
        handlers: [new AccountMarkedAsTesterIntegrationEventHandler(testers)],
      },
      {
        event: AccountUnmarkedAsTesterIntegrationEvent,
        handlers: [new AccountUnmarkedAsTesterIntegrationEventHandler(testers)],
      },
      {
        event: UnitsBlockedIntegrationEvent,
        handlers: [new UnitsBlockedIntegrationEventHandler(listingTerms, calendars, clock)],
      },
      {
        event: UnitsClosedByChannelIntegrationEvent,
        handlers: [new UnitsClosedByChannelIntegrationEventHandler(listingTerms, calendars, clock)],
      },
      {
        event: UnitsOpenedByChannelIntegrationEvent,
        handlers: [new UnitsOpenedByChannelIntegrationEventHandler(calendars, clock)],
      },
      {
        event: RoomTypeRestrictionsSetIntegrationEvent,
        handlers: [new RoomTypeRestrictionsSetIntegrationEventHandler(listingTerms, calendars, clock)],
      },
    ],
    queries: [
      new SearchListingsQueryHandler(
        listingTerms,
        new CalendarsOfListings(calendars),
        ratings,
        clock,
        suspended,
        exchangeRates,
        demoHosts,
        stayPrices,
        travelTimes,
        testers,
      ),
      new GetListingIndexQueryHandler(listingTerms, ratings, suspended, demoHosts, clock, testers),
      new GetCalendarQueryHandler(listingTerms, calendars, collaborators, clock),
      new GetQuoteQueryHandler(quoteQueries, exchangeRates),
      new GetStayPriceQueryHandler(listingTerms, calendars, stayPrices, suspended, clock, codeMisses),
      new GetMyQuotesQueryHandler(quoteQueries, clock),
      new GetBookingQueryHandler(bookingQueries, contacts, listingTerms, collaborators, payments, clock),
      new GetDateChangePreviewQueryHandler(bookings, dateChange, clock),
      new GetBookingHistoryQueryHandler(bookingQueries, listingTerms, collaborators),
      new GetArrivalInstructionsQueryHandler(bookingQueries, listingTerms, collaborators, clock),
      new GetBookingConditionsQueryHandler(bookingQueries, listingTerms, collaborators),
      new GetMyBookingsQueryHandler(bookingQueries, clock),
      new GetListingBookingsQueryHandler(bookingQueries, listingTerms, collaborators),
      new GetMyHoldsQueryHandler(new PostgresHoldQueries(database), clock),
      new GetHostBookingsQueryHandler(bookingQueries, hosts, outsideStays),
      new GetHostDayQueryHandler(bookingQueries, hosts, outsideStays, listingTerms, calendars, clock),
      new GetHostOccupancyQueryHandler(listingTerms, calendars, hosts),
      new GetBookingSourcesQueryHandler(bookingQueries, hosts),
      new GetNightsBookedQueryHandler(listingTerms, calendars, collaborators, nightCaps),
      new GetCalendarLinkQueryHandler(listingTerms, calendars, collaborators, linkSecrets),
      new ExportCalendarQueryHandler(calendarExports, clock),
      new GetImportedCalendarsQueryHandler(listingTerms, calendars, collaborators),
      new GetCalendarConflictsQueryHandler(listingTerms, calendars, collaborators),
      new GetOutsideStaysQueryHandler(outsideStays, listingTerms, collaborators),
      new GetOutsideEarningsQueryHandler(outsideStays, hosts),
      new GetTouristTaxToDeclareQueryHandler(outsideStays, hosts, listingTerms, hostChannels, touristTaxes),
      new GetChannelTouristTaxesQueryHandler(hostChannels, hosts),
    ],
  });
}
