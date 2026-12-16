import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { ReportReversedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { IStayReviewRepository } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewRepository';

/**
 * The anti-corruption reaction to Moderation's word that an upheld decision was reversed on appeal (ADR 154): a review it removed is
 * shown again with its reply, and counts in the ratings again. Other kinds are other contexts'. A review shown already is left as it is,
 * so a delivery twice restores it once.
 */
export class ReportReversedIntegrationEventHandler extends EventHandler<ReportReversedIntegrationEvent> {
  constructor(private readonly reviews: IStayReviewRepository) {
    super();
  }

  async execute(event: ReportReversedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { kind, subjectId } = event.payload;
    if (kind !== 'review') return Result.ok();

    const reviews = await this.reviews.findByReview(subjectId);
    if (!reviews) return Result.fail(new NotFoundException('Reviews', 'Review not found'));

    const restored = reviews.restoreUpheld(subjectId);
    if (restored.isFailure()) return restored;
    if (!restored.data) return Result.ok();

    const saved = await this.reviews.save(reviews);
    if (saved.isFailure()) return saved;

    publishDomainEvents(reviews, context);
    return Result.ok();
  }
}
