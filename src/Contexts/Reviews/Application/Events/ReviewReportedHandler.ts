import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ReviewReportedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ReviewIntegrationEvents';

import { ReviewReportedEvent } from '@Contexts/Reviews/Domain/StayReview/StayReviewEvents';

/**
 * Translates the fact the stay's reviews record when a published review is reported into Reviews' published language, for the context
 * that keeps the reports for the administrators (ADR 63). The report keeps the id it was born with here.
 */
export class ReviewReportedHandler extends EventHandler<ReviewReportedEvent> {
  async execute(event: ReviewReportedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { reportId, reviewId, reviewKind, bookingId, authorId, reporterId, reason, reportedAt } = event.payload;
    publishIntegrationEvent(
      ReviewReportedIntegrationEvent.set({
        reportId,
        reviewId,
        reviewKind,
        bookingId,
        authorId,
        reporterId,
        reason,
        reportedAt,
      }),
      context,
    );
    return Result.ok();
  }
}
