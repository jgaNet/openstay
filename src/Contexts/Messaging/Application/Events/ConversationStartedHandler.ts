import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ConversationStartedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/MessagingIntegrationEvents';

import { ConversationStartedEvent } from '@Contexts/Messaging/Domain/Conversation/ConversationEvents';

/**
 * Translates the fact a conversation records when a traveller first writes to a listing's host into Messaging's published language,
 * for the context that watches for the same first message sent to many hosts (feature 68). Messaging decides nothing of it: what is
 * suspicious is Moderation's rule. The conversation keeps the id it was born with here.
 */
export class ConversationStartedHandler extends EventHandler<ConversationStartedEvent> {
  async execute(event: ConversationStartedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { conversationId, listingId, travellerId, hostId, text, startedAt } = event.payload;
    publishIntegrationEvent(
      ConversationStartedIntegrationEvent.set({ conversationId, listingId, travellerId, hostId, text, startedAt }),
      context,
    );
    return Result.ok();
  }
}
