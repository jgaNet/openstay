import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { MessageReportedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/MessagingIntegrationEvents';

import { MessageReportedEvent } from '@Contexts/Messaging/Domain/Conversation/ConversationEvents';

/**
 * Translates the fact a conversation records when a message is reported into Messaging's published language, for the context that
 * keeps the reports for the administrators (ADR 58). The report keeps the id it was born with here.
 */
export class MessageReportedHandler extends EventHandler<MessageReportedEvent> {
  async execute(event: MessageReportedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { reportId, messageId, conversationId, senderId, reporterId, reason, reportedAt } = event.payload;
    publishIntegrationEvent(
      MessageReportedIntegrationEvent.set({
        reportId,
        messageId,
        conversationId,
        senderId,
        reporterId,
        reason,
        reportedAt,
      }),
      context,
    );
    return Result.ok();
  }
}
