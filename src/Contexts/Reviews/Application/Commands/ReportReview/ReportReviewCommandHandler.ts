import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IStayReviewRepository } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewRepository';

import { ReportReviewCommandEvent } from './ReportReviewCommandEvent';

/**
 * A signed-in account reports a published review of a stay, once, for a reason of 1 to 500 characters. The review is decided by the
 * stay's reviews: one that is not published does not exist for anyone but its author, and an author reports none of their own (ADR 63).
 * A review that does not exist is a not-found. The result is the report's id.
 */
export class ReportReviewCommandHandler extends CommandHandler<ReportReviewCommandEvent> {
  constructor(
    private readonly reviews: IStayReviewRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ReportReviewCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Reviews');
    if (by.isFailure()) return by;

    const reviews = await this.reviews.findByReview(payload.reviewId);
    if (!reviews) return Result.fail(new NotFoundException('Reviews', 'Review not found'));

    const at = this.clock();
    const reported = reviews.reportReview({
      reviewId: payload.reviewId,
      reporterId: by.data.value,
      today: dayOf(at),
      at,
      reason: payload.reason,
    });
    if (reported.isFailure()) return reported;

    const saved = await this.reviews.save(reviews);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(reviews, context);
    return Result.ok({ id: reported.data });
  }
}
