import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { ReportUpheldIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { IStayReviewRepository } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewRepository';

/**
 * The anti-corruption reaction to Moderation's word that a report was upheld (feature 65): when the upheld thing is a review, the
 * review is removed with its reply, and its stay's ratings are those of the reviews that remain. Other kinds are Listings' and
 * Messaging's to act on, and are left alone here. A review already removed is left as it is, so a delivery twice removes it once.
 */
export class ReportUpheldIntegrationEventHandler extends EventHandler<ReportUpheldIntegrationEvent> {
  constructor(private readonly reviews: IStayReviewRepository) {
    super();
  }

  async execute(event: ReportUpheldIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { kind, subjectId } = event.payload;
    if (kind !== 'review') return Result.ok();

    const reviews = await this.reviews.findByReview(subjectId);
    if (!reviews) return Result.fail(new NotFoundException('Reviews', 'Review not found'));

    const removed = reviews.removeUpheld(subjectId);
    if (removed.isFailure()) return removed;
    if (!removed.data) return Result.ok();

    const saved = await this.reviews.save(reviews);
    if (saved.isFailure()) return saved;

    publishDomainEvents(reviews, context);
    return Result.ok();
  }
}
