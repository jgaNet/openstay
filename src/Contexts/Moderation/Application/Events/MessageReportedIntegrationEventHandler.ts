import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { MessageReportedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/MessagingIntegrationEvents';

import { Report } from '@Contexts/Moderation/Domain/Report/Report';
import { IReportRepository } from '@Contexts/Moderation/Domain/Report/Ports/IReportRepository';

/**
 * The anti-corruption reaction to Messaging's reported message: a report is opened on the id Messaging born for it, so the id the
 * reporter was answered finds it here. A fact told twice opens it once. Messaging's payload is read here and nowhere else.
 */
export class MessageReportedIntegrationEventHandler extends EventHandler<MessageReportedIntegrationEvent> {
  constructor(private readonly reports: IReportRepository) {
    super();
  }

  async execute(event: MessageReportedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    if (await this.reports.findById(p.reportId)) return Result.ok();

    const report = Report.create({
      id: p.reportId,
      kind: 'message',
      messageId: p.messageId,
      conversationId: p.conversationId,
      senderId: p.senderId,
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
