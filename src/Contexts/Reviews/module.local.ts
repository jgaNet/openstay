import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { Clock } from '@SharedKernel/Application/Clock';

import { GetBookingReviewsQueryHandler } from '@Contexts/Reviews/Application/Queries/GetBookingReviews/GetBookingReviewsQueryHandler';
import { GetGuestReviewsQueryHandler } from '@Contexts/Reviews/Application/Queries/GetGuestReviews/GetGuestReviewsQueryHandler';
import { GetListingReviewsQueryHandler } from '@Contexts/Reviews/Application/Queries/GetListingReviews/GetListingReviewsQueryHandler';
import { GetHostRatingQueryHandler } from '@Contexts/Reviews/Application/Queries/GetHostRating/GetHostRatingQueryHandler';
import { GetReviewRulesQueryHandler } from '@Contexts/Reviews/Application/Queries/GetReviewRules/GetReviewRulesQueryHandler';
import { ReplyToReviewCommandEvent } from '@Contexts/Reviews/Application/Commands/ReplyToReview/ReplyToReviewCommandEvent';
import { ReplyToReviewCommandHandler } from '@Contexts/Reviews/Application/Commands/ReplyToReview/ReplyToReviewCommandHandler';
import { ReportReviewCommandEvent } from '@Contexts/Reviews/Application/Commands/ReportReview/ReportReviewCommandEvent';
import { ReportReviewCommandHandler } from '@Contexts/Reviews/Application/Commands/ReportReview/ReportReviewCommandHandler';
import { ReportUpheldIntegrationEventHandler } from '@Contexts/Reviews/Application/Events/ReportUpheldIntegrationEventHandler';
import { ReportReversedIntegrationEventHandler } from '@Contexts/Reviews/Application/Events/ReportReversedIntegrationEventHandler';
import { ReviewReportedHandler } from '@Contexts/Reviews/Application/Events/ReviewReportedHandler';
import {
  ReportReversedIntegrationEvent,
  ReportUpheldIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';
import { ReviewReportedEvent } from '@Contexts/Reviews/Domain/StayReview/StayReviewEvents';
import { ReviewGuestCommandEvent } from '@Contexts/Reviews/Application/Commands/ReviewGuest/ReviewGuestCommandEvent';
import { ReviewGuestCommandHandler } from '@Contexts/Reviews/Application/Commands/ReviewGuest/ReviewGuestCommandHandler';
import { ReviewStayCommandEvent } from '@Contexts/Reviews/Application/Commands/ReviewStay/ReviewStayCommandEvent';
import { ReviewStayCommandHandler } from '@Contexts/Reviews/Application/Commands/ReviewStay/ReviewStayCommandHandler';
import { IAccounts } from '@Contexts/Reviews/Application/Ports/IAccounts';
import { IListingHosts } from '@Contexts/Reviews/Application/Ports/IListingHosts';
import { IStays } from '@Contexts/Reviews/Application/Ports/IStays';
import { PostgresStayReviewQueries, PostgresStayReviews } from '@Contexts/Reviews/Infrastructure/PostgresStayReviews';

/**
 * The Reviews context, wired to the database the application keeps its state in (ADR 59, ADR 60). `stays` answers, from Booking's read
 * model, whether a stay took place and who may read its booking; `listings` answers, from Listings' and Accounts' read models, whose
 * listing it is, who manages its organisation and which listings a host has; `accounts` answers whether an account exists, from
 * Accounts' read model, for a host's rating (ADR 61); `clock` is Akoste's date.
 */
export function reviewsWiring(
  database: PostgresDatabase,
  stays: IStays,
  listings: IListingHosts,
  accounts: IAccounts,
  clock: Clock,
): Module {
  const reviews = new PostgresStayReviews(database);
  const queries = new PostgresStayReviewQueries(database);

  return new Module({
    name: 'Reviews',
    commands: [
      {
        event: ReviewStayCommandEvent,
        handlers: [new ReviewStayCommandHandler(reviews, stays, clock)],
      },
      {
        event: ReviewGuestCommandEvent,
        handlers: [new ReviewGuestCommandHandler(reviews, stays, listings, clock)],
      },
      {
        event: ReplyToReviewCommandEvent,
        handlers: [new ReplyToReviewCommandHandler(reviews, listings, clock)],
      },
      {
        event: ReportReviewCommandEvent,
        handlers: [new ReportReviewCommandHandler(reviews, clock)],
      },
    ],
    queries: [
      new GetBookingReviewsQueryHandler(queries, stays, clock),
      new GetListingReviewsQueryHandler(queries, clock),
      new GetGuestReviewsQueryHandler(queries, clock),
      new GetHostRatingQueryHandler(queries, listings, accounts, clock),
      new GetReviewRulesQueryHandler(),
    ],
    domainEvents: [{ event: ReviewReportedEvent, handlers: [new ReviewReportedHandler()] }],
    integrationEvents: [
      {
        event: ReportUpheldIntegrationEvent,
        handlers: [new ReportUpheldIntegrationEventHandler(reviews)],
      },
      {
        event: ReportReversedIntegrationEvent,
        handlers: [new ReportReversedIntegrationEventHandler(reviews)],
      },
    ],
  });
}
