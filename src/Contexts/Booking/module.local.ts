import { Module } from '@Architecture/Application';

import { applicationDatabase } from '@Bootstrap/Fastify/database';

import {
  AcceptBookingRequestCommandEvent,
  AcceptBookingRequestCommandHandler,
  BlockNightsCommandEvent,
  CancelBookingCommandEvent,
  CancelBookingCommandHandler,
  ChangeBookingDatesCommandEvent,
  ChangeBookingDatesCommandHandler,
  BlockNightsCommandHandler,
  BlockNightsInListingsCommandEvent,
  BlockNightsInListingsCommandHandler,
  BookStayCommandEvent,
  BookStayCommandHandler,
  DeclineBookingRequestCommandEvent,
  DeclineBookingRequestCommandHandler,
  HoldNightsCommandEvent,
  HoldNightsCommandHandler,
  ReleaseHoldCommandEvent,
  ReleaseHoldCommandHandler,
  QuoteStayCommandEvent,
  QuoteStayCommandHandler,
  UnblockNightsCommandEvent,
  UnblockNightsCommandHandler,
} from '@Contexts/Booking/Application/Commands';
import {
  AccountClosedIntegrationEventHandler,
  BookingCancelledHandler,
  BookingConfirmedHandler,
  BookingLapsedHandler,
  BookingDeclaredPaidIntegrationEventHandler,
  BookingPaidIntegrationEventHandler,
  BookingRequestAcceptedHandler,
  BookingRequestedHandler,
} from '@Contexts/Booking/Application/Events';
import { LapseUnpaidBookingsSweep } from '@Contexts/Booking/Application/Sweeps/LapseUnpaidBookingsSweep';
import { paymentTtlSeconds } from '@Bootstrap/Fastify/paymentTtl';
import { ExpireBookingRequestsSweep } from '@Contexts/Booking/Application/Sweeps/ExpireBookingRequestsSweep';
import {
  GetBookingHistoryQueryHandler,
  GetBookingQueryHandler,
  GetCalendarQueryHandler,
  GetHostBookingsQueryHandler,
  GetHostOccupancyQueryHandler,
  GetListingBookingsQueryHandler,
  GetBookingConditionsQueryHandler,
  GetMyBookingsQueryHandler,
  GetMyHoldsQueryHandler,
  GetMyQuotesQueryHandler,
  GetQuoteQueryHandler,
  SearchListingsQueryHandler,
} from '@Contexts/Booking/Application/Queries';
import { PostgresBookingQueries } from '@Contexts/Booking/Infrastructure/Postgres/PostgresBookingQueries';
import { PostgresBookingRepository } from '@Contexts/Booking/Infrastructure/Postgres/PostgresBookingRepository';
import { ListingsTerms } from '@Contexts/Booking/Infrastructure/Listings/ListingsTerms';
import { AccountsTravellers } from '@Contexts/Booking/Infrastructure/Accounts/AccountsTravellers';
import { AccountsHosts } from '@Contexts/Booking/Infrastructure/Accounts/AccountsHosts';
import { AccountsContactDetails } from '@Contexts/Booking/Infrastructure/Accounts/AccountsContactDetails';
import { AccountsCollaborators } from '@Contexts/Booking/Infrastructure/Accounts/AccountsCollaborators';
import { PostgresQuoteQueries } from '@Contexts/Booking/Infrastructure/Postgres/PostgresQuoteQueries';
import { PostgresQuoteRepository } from '@Contexts/Booking/Infrastructure/Postgres/PostgresQuoteRepository';
import { accountContacts, accountRoles, organisationMembers } from '@Contexts/Accounts/module.local';
import { quoteTtlSeconds } from '@Bootstrap/Fastify/quoteTtl';
import { bookingRequestTtlSeconds } from '@Bootstrap/Fastify/bookingRequestTtl';
import { PostgresListingCalendarQueries } from '@Contexts/Booking/Infrastructure/Postgres/PostgresListingCalendarQueries';
import { PostgresListingCalendarRepository } from '@Contexts/Booking/Infrastructure/Postgres/PostgresListingCalendarRepository';
import { PostgresHoldRepository } from '@Contexts/Booking/Infrastructure/Postgres/PostgresHoldRepository';
import { PostgresHoldQueries } from '@Contexts/Booking/Infrastructure/Postgres/PostgresHoldQueries';
import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountsIntegrationEvents';
import { HoldLimit } from '@Contexts/Booking/Domain/Hold/HoldLimit';
import { holdTtlSeconds } from '@Bootstrap/Fastify/holdTtl';
import {
  BookingCancelledEvent,
  BookingConfirmedEvent,
  BookingLapsedEvent,
  BookingRequestAcceptedEvent,
  BookingRequestedEvent,
} from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';
import {
  BookingDeclaredPaidIntegrationEvent,
  BookingPaidIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/PaymentsIntegrationEvents';
import { paymentQueries } from '@Contexts/Payments/module.local';
import { PaymentsPaymentStatus } from '@Contexts/Booking/Infrastructure/Payments/PaymentsPaymentStatus';
import { listingTermsQueries, publishedListingQueries } from '@Contexts/Listings/module.local';
import { promotionCodeUses, stayPriceQueries } from '@Contexts/Pricing/module.local';
import { PricingStayPrices } from '@Contexts/Booking/Infrastructure/Pricing/PricingStayPrices';

/** Who is a manager or a viewer of an organisation is Accounts' fact, asked through Booking's own Collaborators port (docs/adr/0025-collaborators-and-permissions.md). */
const collaborators = new AccountsCollaborators(organisationMembers);

/** The price lines a stay adds (the extra guests), asked of Pricing through Booking's own StayPrices port (docs/adr/0043-the-extra-guest-fee.md). */
const stayPrices = new PricingStayPrices(stayPriceQueries, promotionCodeUses);

/** Booking reads listings through its own port, answered from Listings' read side (ADR 3, ADR 4). */
const listingTerms = new ListingsTerms(publishedListingQueries, listingTermsQueries, collaborators);

/** Each listing's calendar, and the nights it reads, over the application's database (docs/adr/0002). */
const calendars = new PostgresListingCalendarRepository(applicationDatabase);
const calendarQueries = new PostgresListingCalendarQueries(applicationDatabase);

/** A booking's payment is Payments' fact, asked through Booking's own PaymentStatus port (docs/adr/0029-paying-a-booking.md). */
const payments = new PaymentsPaymentStatus(paymentQueries);

/** Who is a traveller is Accounts' fact, asked through Booking's own port (docs/adr/0005-quotes-and-the-tourist-tax.md). */
const travellers = new AccountsTravellers(accountRoles);

/** Who is a host is Accounts' fact too, asked through Booking's own Hosts port (docs/adr/0022-the-host-dashboard.md). */
const hosts = new AccountsHosts(accountRoles);

/** Each party's email is Accounts' fact, read once a booking is confirmed, through Booking's own ContactDetails port. */
const contacts = new AccountsContactDetails(accountContacts);

/** Quotes are written once, in the application's database; the quote's validity is read from the environment here. */
const quotes = new PostgresQuoteRepository(applicationDatabase);
const quoteQueries = new PostgresQuoteQueries(applicationDatabase);

/** Bookings are written once, in the application's database, in the same transaction as the nights they take. */
const bookings = new PostgresBookingRepository(applicationDatabase);
const bookingQueries = new PostgresBookingQueries(applicationDatabase);

/**
 * Holds are written once, in the application's database, with the nights they take in the calendars. A traveller holds at
 * most three stays at a time, a rule the domain service counts (docs/adr/0021-holds-and-the-nights-they-hold.md).
 */
const holds = new PostgresHoldRepository(applicationDatabase);
const holdQueries = new PostgresHoldQueries(applicationDatabase);
const holdLimit = new HoldLimit(holds);

/**
 * The sweep that records the expiry of requests nobody decided. It is not a command: the composition root runs it on a
 * timer, and a request already reads as expired at its time (docs/adr/0007-requests-and-the-nights-they-hold.md).
 */
export const bookingRequestSweep = new ExpireBookingRequestsSweep(bookings, calendars);

/**
 * The sweep that lapses the bookings nobody paid by their deadline (docs/adr/0032-unpaid-bookings-lapse.md); like the one
 * above, it is not a command, and the composition root runs it on the jobs' timer.
 */
export const unpaidBookingsSweep = new LapseUnpaidBookingsSweep(bookings, calendars);

/**
 * The Booking context, declared by the strategic session before the first feature (conventions/domain.yaml).
 * The calendar of each listing is its first aggregate; a booking takes its nights, and a request holds them until its host
 * decides or it expires.
 */
export const localBookingModule = new Module({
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
      event: UnblockNightsCommandEvent,
      handlers: [new UnblockNightsCommandHandler(listingTerms, calendars, collaborators)],
    },
    {
      event: QuoteStayCommandEvent,
      handlers: [
        new QuoteStayCommandHandler(listingTerms, travellers, calendarQueries, quotes, quoteTtlSeconds(), stayPrices),
      ],
    },
    {
      event: BookStayCommandEvent,
      handlers: [
        new BookStayCommandHandler(
          listingTerms,
          travellers,
          quoteQueries,
          calendars,
          bookings,
          bookingRequestTtlSeconds(),
          holds,
          paymentTtlSeconds(),
          stayPrices,
        ),
      ],
    },
    {
      event: AcceptBookingRequestCommandEvent,
      handlers: [new AcceptBookingRequestCommandHandler(bookings, listingTerms, collaborators, paymentTtlSeconds())],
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
      handlers: [new ChangeBookingDatesCommandHandler(listingTerms, bookings, calendars, payments, stayPrices)],
    },
    {
      event: HoldNightsCommandEvent,
      handlers: [
        new HoldNightsCommandHandler(
          listingTerms,
          travellers,
          calendarQueries,
          calendars,
          holds,
          holdLimit,
          holdTtlSeconds(),
          stayPrices,
        ),
      ],
    },
    {
      event: ReleaseHoldCommandEvent,
      handlers: [new ReleaseHoldCommandHandler(holds, calendars)],
    },
  ],
  domainEvents: [
    { event: BookingCancelledEvent, handlers: [new BookingCancelledHandler()] },
    { event: BookingConfirmedEvent, handlers: [new BookingConfirmedHandler()] },
    { event: BookingLapsedEvent, handlers: [new BookingLapsedHandler()] },
    { event: BookingRequestedEvent, handlers: [new BookingRequestedHandler()] },
    { event: BookingRequestAcceptedEvent, handlers: [new BookingRequestAcceptedHandler()] },
  ],
  integrationEvents: [
    {
      event: AccountClosedIntegrationEvent,
      handlers: [new AccountClosedIntegrationEventHandler(holds, calendars)],
    },
    { event: BookingPaidIntegrationEvent, handlers: [new BookingPaidIntegrationEventHandler(bookings)] },
    {
      event: BookingDeclaredPaidIntegrationEvent,
      handlers: [new BookingDeclaredPaidIntegrationEventHandler(bookings)],
    },
  ],
  queries: [
    new SearchListingsQueryHandler(listingTerms, calendarQueries),
    new GetCalendarQueryHandler(listingTerms, calendarQueries),
    new GetQuoteQueryHandler(quoteQueries),
    new GetMyQuotesQueryHandler(quoteQueries),
    new GetBookingQueryHandler(bookingQueries, contacts, listingTerms, collaborators, payments),
    new GetBookingHistoryQueryHandler(bookingQueries, listingTerms, collaborators),
    new GetBookingConditionsQueryHandler(bookingQueries, listingTerms, collaborators),
    new GetMyBookingsQueryHandler(bookingQueries),
    new GetListingBookingsQueryHandler(listingTerms, bookingQueries, collaborators),
    new GetMyHoldsQueryHandler(holdQueries),
    new GetHostBookingsQueryHandler(listingTerms, hosts, bookingQueries),
    new GetHostOccupancyQueryHandler(listingTerms, hosts, calendarQueries),
  ],
});
