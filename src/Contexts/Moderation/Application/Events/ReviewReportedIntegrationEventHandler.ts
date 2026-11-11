import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ReviewReportedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ReviewIntegrationEvents';

import { Report } from '@Contexts/Moderation/Domain/Report/Report';
import { IReportRepository } from '@Contexts/Moderation/Domain/Report/Ports/IReportRepository';

/**
 * The anti-corruption reaction to Reviews' reported review: a report of kind review is opened on the id Reviews born for it, so the
 * id the reporter was answered finds it here. A fact told twice opens it once. Reviews' payload is read here and nowhere else.
 */
export class ReviewReportedIntegrationEventHandler extends EventHandler<ReviewReportedIntegrationEvent> {
  constructor(private readonly reports: IReportRepository) {
    super();
  }

  async execute(event: ReviewReportedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    if (await this.reports.findById(p.reportId)) return Result.ok();

    const report = Report.create({
      id: p.reportId,
      kind: 'review',
      reviewId: p.reviewId,
      reviewKind: p.reviewKind,
      bookingId: p.bookingId,
      authorId: p.authorId,
      reporterId: p.reporterId,
      reason: p.reason,
      reportedAt: p.reportedAt,
    });
    if (report.isFailure()) return report;

    const saved = await this.reports.save(report.data);
    if (saved.isFailure()) return saved;
    publishDomainEvents(report.data, context);
    return Result.ok();
  }
}
