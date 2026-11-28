import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { MessageSentIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/MessagingIntegrationEvents';

import { MessageSentEvent } from '@Contexts/Messaging/Domain/Conversation/ConversationEvents';

/**
 * Translates the fact a conversation records when a message is written into Messaging's published language, for the contexts that
 * tell people of it (ADR 57). Messaging knows nothing of who is told: the rule of who is told and how often is Notifications' (ADR 57).
 */
export class MessageSentHandler extends EventHandler<MessageSentEvent> {
  async execute(event: MessageSentEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { messageId, conversationId, senderId, travellerId, hostId } = event.payload;
    publishIntegrationEvent(
      MessageSentIntegrationEvent.set({ messageId, conversationId, senderId, travellerId, hostId }),
      context,
    );
    return Result.ok();
  }
}
