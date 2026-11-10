import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { Clock } from '@SharedKernel/Application/Clock';

import { ReviewStayCommandEvent } from '@Contexts/Reviews/Application/Commands/ReviewStay/ReviewStayCommandEvent';
import { ReviewStayCommandHandler } from '@Contexts/Reviews/Application/Commands/ReviewStay/ReviewStayCommandHandler';
import { GetBookingReviewsQueryHandler } from '@Contexts/Reviews/Application/Queries/GetBookingReviews/GetBookingReviewsQueryHandler';
import { GetListingReviewsQueryHandler } from '@Contexts/Reviews/Application/Queries/GetListingReviews/GetListingReviewsQueryHandler';
import { IStays } from '@Contexts/Reviews/Application/Ports/IStays';
import { PostgresStayReviewQueries, PostgresStayReviews } from '@Contexts/Reviews/Infrastructure/PostgresStayReviews';

/**
 * The Reviews context, wired to the database the application keeps its state in (ADR 59). `stays` answers, from Booking's read
 * model, whether a stay took place and who may read its booking; `clock` is OpenStay's date.
 */
export function reviewsWiring(database: PostgresDatabase, stays: IStays, clock: Clock): Module {
  const reviews = new PostgresStayReviews(database);
  const queries = new PostgresStayReviewQueries(database);

  return new Module({
    name: 'Reviews',
    commands: [
      {
        event: ReviewStayCommandEvent,
        handlers: [new ReviewStayCommandHandler(reviews, stays, clock)],
      },
    ],
    queries: [
      new GetBookingReviewsQueryHandler(queries, stays, clock),
      new GetListingReviewsQueryHandler(queries, clock),
    ],
  });
}
