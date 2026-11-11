import { CommandHandler, EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { ReportUpheldIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { IConversationRepository } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationRepository';

/**
 * The anti-corruption reaction to Moderation's word that an administrator upheld a report (ADR 67): an upheld message is hidden from
 * both parties of its conversation. Moderation's payload is read here and nowhere else in this context. A subject that is not a
 * message is Listings' or Reviews' to change, and nothing here changes for it. A message already hidden changes nothing, so a
 * delivery that comes twice is no second fact.
 *
 * A reaction is not retried by the bus, so a conflict on the conversation (a message written at the same moment) is decided again
 * here, on what that message wrote, up to the attempts a command gets; the failed attempt wrote nothing and published nothing.
 */
export class ReportUpheldIntegrationEventHandler extends EventHandler<ReportUpheldIntegrationEvent> {
  constructor(private readonly conversations: IConversationRepository) {
    super();
  }

  async execute(event: ReportUpheldIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    if (event.payload.kind !== 'message') return Result.ok();
    const messageId = event.payload.subjectId;

    let hidden = await this.#hide(messageId, context);
    for (
      let attempt = 1;
      hidden.isFailure() &&
      hidden.error instanceof ConcurrencyConflictException &&
      attempt < CommandHandler.CONFLICT_ATTEMPTS;
      attempt++
    ) {
      hidden = await this.#hide(messageId, context);
    }
    return hidden;
  }

  /** Reads the conversation of the message afresh, hides it, and saves it; a message this context does not hold is nothing to hide. */
  async #hide(messageId: string, context: ExecutionContext): Promise<IResult<unknown>> {
    const conversation = await this.conversations.findByMessageId(messageId);
    if (!conversation) return Result.ok();

    const hidden = conversation.hide(messageId);
    if (hidden.isFailure()) return hidden;

    const saved = await this.conversations.save(conversation);
    if (saved.isFailure()) return saved;

    publishDomainEvents(conversation, context);
    return Result.ok();
  }
}
