import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IStays } from '@Contexts/Reviews/Application/Ports/IStays';
import { publishedOn, toGuestReviewView, toReviewView } from '@Contexts/Reviews/Application/ReviewViews';
import { IStayReviewQueries } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewQueries';
import { GuestReviewView, ReviewView } from '@Contexts/Reviews/Domain/StayReview/StayReviewReadModels';

export type GetBookingReviewsQuery = { bookingId: string };

/**
 * Anyone who reads the booking reads each of its two reviews when the caller wrote it or the stay's reviews are published; otherwise
 * that one is `null` (ADR 60). A booking the caller cannot read does not exist for them.
 */
export class GetBookingReviewsQueryHandler extends QueryHandler<
  IStayReviewQueries,
  GetBookingReviewsQuery,
  IResult<{ traveller: ReviewView | null; host: GuestReviewView | null }>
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

    const reviews = await this.queries.findByBooking(bookingId);
    if (!reviews) return Result.ok({ traveller: null, host: null });

    const published = publishedOn(reviews, dayOf(at));
    const { traveller, guest } = reviews;
    return Result.ok({
      traveller:
        traveller && !traveller.removed && (traveller.authorId === by.data.value || published)
          ? toReviewView(traveller)
          : null,
      host:
        guest && !guest.removed && (guest.authorId === by.data.value || published) ? toGuestReviewView(guest) : null,
    });
  }
}
