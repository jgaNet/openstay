import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';

import { publishedOn, toReviewView } from '@Contexts/Reviews/Application/ReviewViews';
import { IStayReviewQueries } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewQueries';
import { ReviewView } from '@Contexts/Reviews/Domain/StayReview/StayReviewReadModels';

export type GetListingReviewsQuery = { listingId: string };

/** Anyone reads the published traveller's reviews of a listing, the most recently written first (ADR 60). */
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
    const today = dayOf(this.clock());
    const stays = await this.queries.findByListing(listingId);
    const reviews = stays.flatMap(stay =>
      stay.traveller && !stay.traveller.removed && publishedOn(stay, today) ? [toReviewView(stay.traveller)] : [],
    );
    return Result.ok(reviews);
  }
}
