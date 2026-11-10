import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IStays } from '@Contexts/Reviews/Application/Ports/IStays';
import { toReviewView } from '@Contexts/Reviews/Application/ReviewViews';
import { isPublished } from '@Contexts/Reviews/Domain/StayReview/ReviewWindow';
import { IStayReviewQueries } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewQueries';
import { ReviewView } from '@Contexts/Reviews/Domain/StayReview/StayReviewReadModels';

export type GetBookingReviewsQuery = { bookingId: string };

/**
 * Anyone who reads the booking reads the traveller's review of it when the caller wrote it or it is published; otherwise `null`.
 * A booking the caller cannot read does not exist for them.
 */
export class GetBookingReviewsQueryHandler extends QueryHandler<
  IStayReviewQueries,
  GetBookingReviewsQuery,
  IResult<{ traveller: ReviewView | null }>
> {
  constructor(
    queries: IStayReviewQueries,
    private readonly stays: IStays,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute({ bookingId }: GetBookingReviewsQuery, context: ExecutionContext) {
    const by = requireSignedIn(context, 'Reviews');
    if (by.isFailure()) return Result.fail(by.error);

    const at = this.clock();
    const stay = await this.stays.findStay(bookingId, by.data.value, dayOf(at), at);
    if (!stay || !stay.mayRead) return Result.fail(new NotFoundException('Reviews', 'Booking not found'));

    const review = await this.queries.findByBooking(bookingId);
    const visible = review !== null && (review.authorId === by.data.value || isPublished(review.checkOut, dayOf(at)));
    return Result.ok({ traveller: review && visible ? toReviewView(review) : null });
  }
}
