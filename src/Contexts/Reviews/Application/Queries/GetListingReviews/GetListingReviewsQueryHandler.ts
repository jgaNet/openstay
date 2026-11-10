import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';

import { toReviewView } from '@Contexts/Reviews/Application/ReviewViews';
import { IStayReviewQueries } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewQueries';
import { ReviewView } from '@Contexts/Reviews/Domain/StayReview/StayReviewReadModels';

export type GetListingReviewsQuery = { listingId: string };

/** Anyone reads the published reviews of a listing, the most recently written first. */
export class GetListingReviewsQueryHandler extends QueryHandler<
  IStayReviewQueries,
  GetListingReviewsQuery,
  IResult<ReviewView[]>
> {
  constructor(
    queries: IStayReviewQueries,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute({ listingId }: GetListingReviewsQuery, _context: ExecutionContext) {
    const reviews = await this.queries.findPublishedByListing(listingId, dayOf(this.clock()));
    return Result.ok(reviews.map(toReviewView));
  }
}
