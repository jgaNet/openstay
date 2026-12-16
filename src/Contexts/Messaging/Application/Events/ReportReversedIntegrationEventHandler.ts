import { CommandHandler, EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { ReportReversedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { IConversationRepository } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationRepository';

/**
 * The anti-corruption reaction to Moderation's word that an upheld decision was reversed on appeal (ADR 154): a message it hid is shown
 * again to both parties of its conversation. A subject that is not a message is another context's. A message shown already changes
 * nothing, so a delivery that comes twice is no second fact. A conflict on the conversation is decided again, as for a hiding.
 */
export class ReportReversedIntegrationEventHandler extends EventHandler<ReportReversedIntegrationEvent> {
  constructor(private readonly conversations: IConversationRepository) {
    super();
  }

  async execute(event: ReportReversedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    if (event.payload.kind !== 'message') return Result.ok();
    const messageId = event.payload.subjectId;

    let shown = await this.#show(messageId, context);
    for (
      let attempt = 1;
      shown.isFailure() &&
      shown.error instanceof ConcurrencyConflictException &&
      attempt < CommandHandler.CONFLICT_ATTEMPTS;
      attempt++
    ) {
      shown = await this.#show(messageId, context);
    }
    return shown;
  }

  /** Reads the conversation of the message afresh, shows the message again, and saves it; a message this context does not hold is nothing to show. */
  async #show(messageId: string, context: ExecutionContext): Promise<IResult<unknown>> {
    const conversation = await this.conversations.findByMessageId(messageId);
    if (!conversation) return Result.ok();

    const shown = conversation.showAgain(messageId);
    if (shown.isFailure()) return shown;

    const saved = await this.conversations.save(conversation);
    if (saved.isFailure()) return saved;

    publishDomainEvents(conversation, context);
    return Result.ok();
  }
}
