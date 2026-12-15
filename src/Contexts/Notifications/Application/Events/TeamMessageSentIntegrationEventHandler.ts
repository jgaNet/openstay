import { CommandHandler, EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { TeamMessageSentIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/MessagingIntegrationEvents';

import { IAdministrators } from '@Contexts/Notifications/Domain/Notice/Ports/IAdministrators';
import { MessageNoticeOwing } from '@Contexts/Notifications/Domain/MessageNotice/MessageNoticeOwing';

/**
 * The anti-corruption reaction to Messaging's message in a conversation with the Akoste team (ADR 133): a message the team wrote is
 * owed to its account as the notice of a new message, at most once per window, under the account's preference for messages; a message
 * the account wrote is owed to each administrator, the one who wrote it aside, as a `team-message`, under each one's preference and
 * window (ADR 153). Messaging's payload is read here and nowhere else in this context. A conflict on a window is decided again here,
 * as for any message.
 */
export class TeamMessageSentIntegrationEventHandler extends EventHandler<TeamMessageSentIntegrationEvent> {
  constructor(
    private readonly owing: MessageNoticeOwing,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: TeamMessageSentIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { fromTeam, accountId, senderId, messageId, conversationId } = event.payload;
    const message = { messageId, conversationId };
    if (fromTeam) return this.oweOne(accountId, message, 'message', context);

    for (const administrator of await this.administrators.ids()) {
      if (administrator === senderId) continue;
      const owed = await this.oweOne(administrator, message, 'team-message', context);
      if (owed.isFailure()) return owed;
    }
    return Result.ok();
  }

  private async oweOne(
    told: string,
    message: { messageId: string; conversationId: string },
    kind: 'message' | 'team-message',
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    let owed = await this.owing.oweTo(told, message, this.clock(), kind);
    for (
      let attempt = 1;
      owed.isFailure() &&
      owed.error instanceof ConcurrencyConflictException &&
      attempt < CommandHandler.CONFLICT_ATTEMPTS;
      attempt++
    ) {
      owed = await this.owing.oweTo(told, message, this.clock(), kind);
    }
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
