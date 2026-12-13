import { CommandHandler, EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { TeamMessageSentIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/MessagingIntegrationEvents';

import { MessageNoticeOwing } from '@Contexts/Notifications/Domain/MessageNotice/MessageNoticeOwing';

/**
 * The anti-corruption reaction to Messaging's message in a conversation with the Port Ouvert team (ADR 133): a message the team wrote is
 * owed to its account as the notice of a new message, at most once per window, under the account's preference for messages; a message
 * the account wrote tells nobody, as the administrators read their page. Messaging's payload is read here and nowhere else in this
 * context. A conflict on the window is decided again here, as for any message.
 */
export class TeamMessageSentIntegrationEventHandler extends EventHandler<TeamMessageSentIntegrationEvent> {
  constructor(
    private readonly owing: MessageNoticeOwing,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: TeamMessageSentIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { fromTeam, accountId, messageId, conversationId } = event.payload;
    if (!fromTeam) return Result.ok();

    const message = { messageId, conversationId };
    let owed = await this.owing.oweTo(accountId, message, this.clock());
    for (
      let attempt = 1;
      owed.isFailure() &&
      owed.error instanceof ConcurrencyConflictException &&
      attempt < CommandHandler.CONFLICT_ATTEMPTS;
      attempt++
    ) {
      owed = await this.owing.oweTo(accountId, message, this.clock());
    }
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
