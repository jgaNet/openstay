import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { MessageReportedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/MessagingIntegrationEvents';

import { ModerationCase } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCase';
import { IModerationCaseRepository } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IModerationCaseRepository';

/** How many times the reaction re-reads the case when another writer saved it first (ADR 53). */
const CONFLICT_ATTEMPTS = 3;

/**
 * The anti-corruption reaction to Messaging's reported message: the report is kept on the case of the message, under the id Messaging born for it, so the id the reporter was answered finds it here (ADR 66).
 * A fact told twice is kept once. A conflict re-reads the case and re-decides, up to three attempts.
 */
export class MessageReportedIntegrationEventHandler extends EventHandler<MessageReportedIntegrationEvent> {
  constructor(private readonly cases: IModerationCaseRepository) {
    super();
  }

  async execute(event: MessageReportedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    const subject = { kind: 'message' as const, subjectId: p.messageId };
    for (let attempt = 1; ; attempt++) {
      const moderationCase = (await this.cases.findBySubject(subject)) ?? ModerationCase.open(subject);
      if (moderationCase.holds(p.reportId)) return Result.ok();

      const received = moderationCase.receive({
        id: p.reportId,
        reporterId: p.reporterId,
        ownerId: p.senderId,
        reason: p.reason,
        reportedAt: p.reportedAt,
      });
      if (received.isFailure()) return received;

      const saved = await this.cases.save(moderationCase);
      if (saved.isFailure()) {
        if (saved.error.type === 'ConcurrencyConflict' && attempt < CONFLICT_ATTEMPTS) continue;
        return saved;
      }
      publishDomainEvents(moderationCase, context);
      return Result.ok();
    }
  }
}
