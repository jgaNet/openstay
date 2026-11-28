import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { publishedOn, toGuestReviewView } from '@Contexts/Reviews/Application/ReviewViews';
import { IStayReviewQueries } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewQueries';
import { GuestReviewView } from '@Contexts/Reviews/Domain/StayReview/StayReviewReadModels';

export type GetGuestReviewsQuery = { travellerId: string };

/**
 * Any signed-in account reads the published guest reviews of a traveller, the most recently written first (ADR 60). A guest review
 * is published with its stay's traveller review, or when the stay's window closes.
 */
export class GetGuestReviewsQueryHandler extends QueryHandler<
  IStayReviewQueries,
  GetGuestReviewsQuery,
  IResult<GuestReviewView[]>
> {
  constructor(
    queries: IStayReviewQueries,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute({ travellerId }: GetGuestReviewsQuery, context: ExecutionContext) {
    const by = requireSignedIn(context, 'Reviews');
    if (by.isFailure()) return Result.fail(by.error);

    const today = dayOf(this.clock());
    const stays = await this.queries.findByTraveller(travellerId);
    const reviews = stays.flatMap(stay =>
      stay.guest && !stay.guest.removed && publishedOn(stay, today) ? [toGuestReviewView(stay.guest)] : [],
    );
    return Result.ok(reviews);
  }
}
