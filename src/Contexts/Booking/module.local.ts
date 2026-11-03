import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { accountContacts, accountRoles, organisationMemberships } from '@Contexts/Accounts/module.local';
import { AcceptBookingRequestCommandEvent } from '@Contexts/Booking/Application/Commands/AcceptBookingRequest/AcceptBookingRequestCommandEvent';
import { AcceptBookingRequestCommandHandler } from '@Contexts/Booking/Application/Commands/AcceptBookingRequest/AcceptBookingRequestCommandHandler';
import { BlockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNights/BlockNightsCommandEvent';
import { BlockNightsCommandHandler } from '@Contexts/Booking/Application/Commands/BlockNights/BlockNightsCommandHandler';
import { BlockNightsInListingsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNightsInListings/BlockNightsInListingsCommandEvent';
import { BlockNightsInListingsCommandHandler } from '@Contexts/Booking/Application/Commands/BlockNightsInListings/BlockNightsInListingsCommandHandler';
import { BookStayCommandEvent } from '@Contexts/Booking/Application/Commands/BookStay/BookStayCommandEvent';
import { BookStayCommandHandler } from '@Contexts/Booking/Application/Commands/BookStay/BookStayCommandHandler';
import { CancelBookingCommandEvent } from '@Contexts/Booking/Application/Commands/CancelBooking/CancelBookingCommandEvent';
import { CancelBookingCommandHandler } from '@Contexts/Booking/Application/Commands/CancelBooking/CancelBookingCommandHandler';
import { ChangeBookingDatesCommandEvent } from '@Contexts/Booking/Application/Commands/ChangeBookingDates/ChangeBookingDatesCommandEvent';
import { ChangeBookingDatesCommandHandler } from '@Contexts/Booking/Application/Commands/ChangeBookingDates/ChangeBookingDatesCommandHandler';
import { DeclineBookingRequestCommandEvent } from '@Contexts/Booking/Application/Commands/DeclineBookingRequest/DeclineBookingRequestCommandEvent';
import { DeclineBookingRequestCommandHandler } from '@Contexts/Booking/Application/Commands/DeclineBookingRequest/DeclineBookingRequestCommandHandler';
import { HoldNightsCommandEvent } from '@Contexts/Booking/Application/Commands/HoldNights/HoldNightsCommandEvent';
import { HoldNightsCommandHandler } from '@Contexts/Booking/Application/Commands/HoldNights/HoldNightsCommandHandler';
import { ReleaseHoldCommandEvent } from '@Contexts/Booking/Application/Commands/ReleaseHold/ReleaseHoldCommandEvent';
import { ReleaseHoldCommandHandler } from '@Contexts/Booking/Application/Commands/ReleaseHold/ReleaseHoldCommandHandler';
import { QuoteStayCommandEvent } from '@Contexts/Booking/Application/Commands/QuoteStay/QuoteStayCommandEvent';
import { QuoteStayCommandHandler } from '@Contexts/Booking/Application/Commands/QuoteStay/QuoteStayCommandHandler';
import { UnblockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/UnblockNights/UnblockNightsCommandEvent';
import { UnblockNightsCommandHandler } from '@Contexts/Booking/Application/Commands/UnblockNights/UnblockNightsCommandHandler';
import { GetBookingQueryHandler } from '@Contexts/Booking/Application/Queries/GetBooking/GetBookingQueryHandler';
import { GetBookingConditionsQueryHandler } from '@Contexts/Booking/Application/Queries/GetBookingConditions/GetBookingConditionsQueryHandler';
import { GetBookingHistoryQueryHandler } from '@Contexts/Booking/Application/Queries/GetBookingHistory/GetBookingHistoryQueryHandler';
import { GetCalendarQueryHandler } from '@Contexts/Booking/Application/Queries/GetCalendar/GetCalendarQueryHandler';
import { GetHostBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetHostBookings/GetHostBookingsQueryHandler';
import { GetHostOccupancyQueryHandler } from '@Contexts/Booking/Application/Queries/GetHostOccupancy/GetHostOccupancyQueryHandler';
import { GetListingBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetListingBookings/GetListingBookingsQueryHandler';
import { GetMyBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyBookings/GetMyBookingsQueryHandler';
import { GetMyHoldsQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyHolds/GetMyHoldsQueryHandler';
import { GetMyQuotesQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyQuotes/GetMyQuotesQueryHandler';
import { GetQuoteQueryHandler } from '@Contexts/Booking/Application/Queries/GetQuote/GetQuoteQueryHandler';
import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries/SearchListings/SearchListingsQueryHandler';
import { MarkBookingDeclaredPaidHandler } from '@Contexts/Booking/Application/Events/MarkBookingDeclaredPaidHandler';
import { MarkBookingPaidHandler } from '@Contexts/Booking/Application/Events/MarkBookingPaidHandler';
import { PublishBookingAcceptedHandler } from '@Contexts/Booking/Application/Events/PublishBookingAcceptedHandler';
import { PublishBookingConfirmedHandler } from '@Contexts/Booking/Application/Events/PublishBookingConfirmedHandler';
import { PublishBookingRequestedHandler } from '@Contexts/Booking/Application/Events/PublishBookingRequestedHandler';
import { ExpireBookingRequestsSweep } from '@Contexts/Booking/Application/Sweeps/ExpireBookingRequestsSweep';
import { LapseUnpaidBookingsSweep } from '@Contexts/Booking/Application/Sweeps/LapseUnpaidBookingsSweep';
import { PublishBookingLapsedHandler } from '@Contexts/Booking/Application/Events/PublishBookingLapsedHandler';
import { PublishBookingCancelledHandler } from '@Contexts/Booking/Application/Events/PublishBookingCancelledHandler';
import { PublishBookingDatesChangedHandler } from '@Contexts/Booking/Application/Events/PublishBookingDatesChangedHandler';
import {
  BookingCancelledEvent,
  BookingDatesChangedEvent,
  BookingConfirmedEvent,
  BookingLapsedEvent,
  BookingRequestAcceptedEvent,
  BookingRequestedEvent,
} from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';
import { AccountsCollaborators } from '@Contexts/Booking/Infrastructure/AccountsCollaborators';
import { AccountsContactDetails } from '@Contexts/Booking/Infrastructure/AccountsContactDetails';
import { AccountsHosts } from '@Contexts/Booking/Infrastructure/AccountsHosts';
import { AccountsTravellers } from '@Contexts/Booking/Infrastructure/AccountsTravellers';
import { BookingRecordsOfTravellers } from '@Contexts/Booking/Infrastructure/BookingRecordsOfTravellers';
import { BookingRecordsOfStays } from '@Contexts/Booking/Infrastructure/BookingRecordsOfStays';
import { ReleaseHoldsOfClosedAccountHandler } from '@Contexts/Booking/Application/Events/ReleaseHoldsOfClosedAccountHandler';
import { IStaysToComeRecords } from '@Contexts/Booking/Domain/Ports/IStaysToComeRecords';
import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';
import { ListingsAsTerms } from '@Contexts/Booking/Infrastructure/ListingsAsTerms';
import { PaymentsForBookings } from '@Contexts/Booking/Infrastructure/PaymentsForBookings';
import { PricingAsStayPrices } from '@Contexts/Booking/Infrastructure/PricingAsStayPrices';
import {
  extraGuestFees,
  lastMinuteDiscounts,
  nightlyPrices,
  promotionCodeTerms,
  promotionCodeUses,
} from '@Contexts/Pricing/module.local';
import { PostgresBookings } from '@Contexts/Booking/Infrastructure/PostgresBookings';
import { PostgresCalendars } from '@Contexts/Booking/Infrastructure/PostgresCalendars';
import { PostgresHolds } from '@Contexts/Booking/Infrastructure/PostgresHolds';
import { PostgresQuotes } from '@Contexts/Booking/Infrastructure/PostgresQuotes';
import { publishedListings, termsOfListings } from '@Contexts/Listings/module.local';
import {
  BookingDeclaredPaidIntegrationEvent,
  BookingPaidIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/PaymentIntegrationEvents';
import { paymentStatuses } from '@Contexts/Payments/module.local';

const listingTerms = new ListingsAsTerms(publishedListings, termsOfListings);
const calendars = new PostgresCalendars(PostgresDatabase.shared);
const quotes = new PostgresQuotes(PostgresDatabase.shared);
const bookings = new PostgresBookings(PostgresDatabase.shared);
const holds = new PostgresHolds(PostgresDatabase.shared);
/** What Accounts' export reads of a traveller's bookings, quotes and holds, as Booking's read port (ADR 53). */
export const bookingRecordsOfTravellers = new BookingRecordsOfTravellers(bookings, quotes, holds);
/** What Accounts asks of an account's stays to come before it closes, as Booking's read port (feature 50, ADR 54). */
export const staysToComeRecords: IStaysToComeRecords = new BookingRecordsOfStays(bookings);
const travellers = new AccountsTravellers(accountRoles);
const hosts = new AccountsHosts(accountRoles);
const contactDetails = new AccountsContactDetails(accountContacts);
// Whether a caller is a member of the organisation a listing is in, and as what: Accounts says, through the port Booking owns (ADR 28).
const collaborators = new AccountsCollaborators(organisationMemberships);
// What a booking's payment is, as Payments says it: asked through a port Booking owns (ADR 32).
const paymentStatus = new PaymentsForBookings(paymentStatuses);
// What a stay costs beyond its nights is Pricing's fact, asked through a port Booking owns (StayPrices).
const stayPrices = new PricingAsStayPrices(
  extraGuestFees,
  lastMinuteDiscounts,
  promotionCodeTerms,
  promotionCodeUses,
  nightlyPrices,
);

/**
 * The sweep that expires the requests nobody decided in time (ADR 8). It is not a command: the composition root runs it on a
 * timer, in a context of its own, and it is named here because it is the wiring's, not the bootstrap's.
 */
export const expireBookingRequests = new ExpireBookingRequestsSweep(bookings, calendars);

/**
 * The sweep that lapses the confirmed bookings nobody paid by their deadline (ADR 34). Like the one above, the composition root runs it on the
 * jobs timer, and it is named here because it is the wiring's.
 */
export const lapseUnpaidBookings = new LapseUnpaidBookingsSweep(bookings, calendars);

/**
 * The Booking context: the search, which asks Listings for the published listings through a port it owns (ListingTerms,
 * ADR 4) and keeps those its calendars allow; the calendar of each listing, which its host blocks and frees (ADR 5); the
 * quotes, which a traveller asks for and reads, asking Accounts whether the caller is a traveller through a port it owns
 * (Travellers, ADR 6); and the bookings, which a traveller books from a quote, the calendar taking its nights in the same
 * transaction (ADR 7). A booking in a request listing waits for its host, who accepts or declines it; a request its host
 * leaves undecided expires (ADR 8). Each change of a booking's state is kept with who made it and when, and read as its history;
 * once a booking is confirmed, its parties read each other's email, asked of Accounts through a port Booking owns (ADR 10).
 * A traveller may hold the nights of a stay while deciding: a hold takes them in the calendar until its time, and a booking of
 * the traveller uses it up (ADR 24). A member of a listing's organisation decides on its bookings and calendar as its host would,
 * as far as its permission says, asking Accounts through the Collaborators port (ADR 28).
 *
 * The validity of a quote, the time a request waits and the time a hold runs are facts of the deployment, so the module is made by
 * the composition root, which reads `QUOTE_TTL_SECONDS`, `BOOKING_REQUEST_TTL_SECONDS`, `HOLD_TTL_SECONDS` and `PAYMENT_TTL_SECONDS` and
 * gives them here. A confirmed booking is due to be paid `paymentTtlSeconds` after it is confirmed, and lapses if it is not (ADR 34).
 */
export function createBookingModule({
  quoteTtlSeconds,
  requestTtlSeconds,
  holdTtlSeconds,
  paymentTtlSeconds,
}: {
  quoteTtlSeconds: number;
  requestTtlSeconds: number;
  holdTtlSeconds: number;
  paymentTtlSeconds: number;
}): Module {
  return new Module({
    name: 'Booking',
    commands: [
      {
        event: BlockNightsCommandEvent,
        handlers: [new BlockNightsCommandHandler(listingTerms, calendars, collaborators)],
      },
      {
        event: BlockNightsInListingsCommandEvent,
        handlers: [new BlockNightsInListingsCommandHandler(listingTerms, calendars)],
      },
      {
        event: HoldNightsCommandEvent,
        handlers: [new HoldNightsCommandHandler(listingTerms, calendars, travellers, holds, holdTtlSeconds)],
      },
      { event: ReleaseHoldCommandEvent, handlers: [new ReleaseHoldCommandHandler(holds, calendars)] },
      {
        event: UnblockNightsCommandEvent,
        handlers: [new UnblockNightsCommandHandler(listingTerms, calendars, collaborators)],
      },
      {
        event: QuoteStayCommandEvent,
        handlers: [
          new QuoteStayCommandHandler(listingTerms, calendars, holds, travellers, quotes, stayPrices, quoteTtlSeconds),
        ],
      },
      {
        event: BookStayCommandEvent,
        handlers: [
          new BookStayCommandHandler(
            listingTerms,
            calendars,
            quotes,
            bookings,
            holds,
            stayPrices,
            requestTtlSeconds,
            paymentTtlSeconds,
          ),
        ],
      },
      {
        event: AcceptBookingRequestCommandEvent,
        handlers: [
          new AcceptBookingRequestCommandHandler(bookings, calendars, listingTerms, collaborators, paymentTtlSeconds),
        ],
      },
      {
        event: DeclineBookingRequestCommandEvent,
        handlers: [new DeclineBookingRequestCommandHandler(bookings, calendars, listingTerms, collaborators)],
      },
      {
        event: CancelBookingCommandEvent,
        handlers: [new CancelBookingCommandHandler(bookings, calendars, listingTerms, collaborators)],
      },
      {
        event: ChangeBookingDatesCommandEvent,
        handlers: [
          new ChangeBookingDatesCommandHandler(
            listingTerms,
            calendars,
            travellers,
            bookings,
            paymentStatus,
            stayPrices,
            quoteTtlSeconds,
          ),
        ],
      },
    ],
    // What each new booking tells the other contexts, once it is durable: the host hears of it through Notifications (ADR 11).
    domainEvents: [
      { event: BookingConfirmedEvent, handlers: [new PublishBookingConfirmedHandler()] },
      { event: BookingRequestedEvent, handlers: [new PublishBookingRequestedHandler()] },
      { event: BookingRequestAcceptedEvent, handlers: [new PublishBookingAcceptedHandler()] },
      { event: BookingLapsedEvent, handlers: [new PublishBookingLapsedHandler()] },
      { event: BookingCancelledEvent, handlers: [new PublishBookingCancelledHandler()] },
      { event: BookingDatesChangedEvent, handlers: [new PublishBookingDatesChangedHandler()] },
    ],
    // Payments says a booking is paid: Booking keeps "paid" as its own fact, and nothing else changes (ADR 32).
    // A host's declaration of a booking paid directly stops its lapse just the same (feature 36).
    integrationEvents: [
      { event: BookingPaidIntegrationEvent, handlers: [new MarkBookingPaidHandler(bookings)] },
      { event: BookingDeclaredPaidIntegrationEvent, handlers: [new MarkBookingDeclaredPaidHandler(bookings)] },
      // A closed account's holds are released, and their nights free again (feature 50, ADR 54).
      { event: AccountClosedIntegrationEvent, handlers: [new ReleaseHoldsOfClosedAccountHandler(holds, calendars)] },
    ],
    queries: [
      new SearchListingsQueryHandler(listingTerms, calendars),
      new GetCalendarQueryHandler(listingTerms, calendars, collaborators),
      new GetQuoteQueryHandler(quotes),
      new GetBookingQueryHandler(bookings, contactDetails, listingTerms, collaborators, paymentStatus),
      new GetBookingHistoryQueryHandler(bookings, listingTerms, collaborators),
      new GetBookingConditionsQueryHandler(bookings, listingTerms, collaborators),
      new GetMyBookingsQueryHandler(bookings),
      new GetListingBookingsQueryHandler(listingTerms, bookings, collaborators),
      new GetHostBookingsQueryHandler(listingTerms, hosts, bookings),
      new GetHostOccupancyQueryHandler(listingTerms, hosts, calendars),
      new GetMyHoldsQueryHandler(holds),
      new GetMyQuotesQueryHandler(quotes),
    ],
  });
}
