import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IStays } from '@Contexts/Reviews/Application/Ports/IStays';
import { IStayReviewRepository } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewRepository';
import { StayAlreadyReviewed, NotTheTraveller } from '@Contexts/Reviews/Domain/StayReview/StayReviewExceptions';
import { StayReviews } from '@Contexts/Reviews/Domain/StayReview/StayReviews';

import { ReviewStayCommandEvent } from './ReviewStayCommandEvent';

/**
 * The traveller of a stay that took place writes its review, once, in the window after the check-out. A booking the caller cannot
 * read does not exist for them. A second review of the stay is refused, also when two are sent at once: the second write conflicts,
 * and the retry finds the first. The result is the review's id.
 */
export class ReviewStayCommandHandler extends CommandHandler<ReviewStayCommandEvent> {
  constructor(
    private readonly reviews: IStayReviewRepository,
    private readonly stays: IStays,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ReviewStayCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Reviews');
    if (by.isFailure()) return by;

    const at = this.clock();
    const stay = await this.stays.findStay(payload.bookingId, by.data.value, dayOf(at), at);
    if (!stay || !stay.mayRead) return Result.fail(new NotFoundException('Reviews', 'Booking not found'));
    if (stay.travellerId !== by.data.value) return Result.fail(new NotTheTraveller(payload.bookingId));
    if (await this.reviews.findByBooking(payload.bookingId)) {
      return Result.fail(new StayAlreadyReviewed(payload.bookingId));
    }

    const review = StayReviews.create({
      bookingId: payload.bookingId,
      listingId: stay.listingId,
      authorId: by.data.value,
      checkOut: stay.checkOut,
      tookPlace: stay.tookPlace,
      today: dayOf(at),
      at,
      cleanliness: payload.cleanliness,
      accuracy: payload.accuracy,
      communication: payload.communication,
      comment: payload.comment,
    });
    if (review.isFailure()) return review;

    const saved = await this.reviews.save(review.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(review.data, context);
    return Result.ok({ id: review.data.reviewId });
  }
}
