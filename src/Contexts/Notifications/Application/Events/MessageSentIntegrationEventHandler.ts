import { CommandHandler, EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { MessageSentIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/MessagingIntegrationEvents';
import { Clock } from '@SharedKernel/Application/Clock';

import { MessageNoticeOwing } from '@Contexts/Notifications/Domain/MessageNotice/MessageNoticeOwing';

/**
 * The anti-corruption reaction to Messaging's sent message: the other side of its conversation is owed a notice, at most once
 * per window. Messaging's payload is read here and nowhere else in this context.
 *
 * A reaction is not retried by the bus, so a conflict on the window (another message of the same conversation decided it at the
 * same moment) is decided again here, on what that message wrote, up to the attempts a command gets. It stays in the one
 * transaction: nothing is written before the window, so the conflicting attempt has nothing to undo.
 */
export class MessageSentIntegrationEventHandler extends EventHandler<MessageSentIntegrationEvent> {
  constructor(
    private readonly owing: MessageNoticeOwing,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: MessageSentIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const message = {
      messageId: event.payload.messageId,
      conversationId: event.payload.conversationId,
      senderId: event.payload.senderId,
      travellerId: event.payload.travellerId,
      hostId: event.payload.hostId,
    };

    let owed = await this.owing.owe(message, this.clock());
    for (
      let attempt = 1;
      owed.isFailure() &&
      owed.error instanceof ConcurrencyConflictException &&
      attempt < CommandHandler.CONFLICT_ATTEMPTS;
      attempt++
    ) {
      owed = await this.owing.owe(message, this.clock());
    }
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
