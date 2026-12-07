import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { ActingEndedEvent } from '@Contexts/Accounts/Domain/ActingSession/ActingSessionEvents';

/**
 * Announces to Backoffice that an administrator ended their session acting as an account (ADR 124), for the audit log: who, when,
 * the account, and the reason the session was started for as the note. Durable with the end, in the same transaction.
 */
export class ActingEndedHandler extends EventHandler<ActingEndedEvent> {
  async execute(event: ActingEndedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { administratorId, accountId, reason, endedAt } = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'acting-ended',
        subjectId: accountId,
        adminId: administratorId,
        note: reason,
        at: endedAt,
      }),
      context,
    );
    return Result.ok();
  }
}
