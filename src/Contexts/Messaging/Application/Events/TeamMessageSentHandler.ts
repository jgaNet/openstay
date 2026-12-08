import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { TeamMessageSentIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/MessagingIntegrationEvents';

import { TeamMessageSentEvent } from '@Contexts/Messaging/Domain/TeamConversation/TeamConversationEvents';

/**
 * Translates the fact a team conversation records when a message is written into Messaging's published language (ADR 133): whom it
 * tells and how is Notifications' rule, as for any message (ADR 57).
 */
export class TeamMessageSentHandler extends EventHandler<TeamMessageSentEvent> {
  async execute(event: TeamMessageSentEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { messageId, conversationId, accountId, senderId, fromTeam } = event.payload;
    publishIntegrationEvent(
      TeamMessageSentIntegrationEvent.set({ messageId, conversationId, accountId, senderId, fromTeam }),
      context,
    );
    return Result.ok();
  }
}
