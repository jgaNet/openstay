import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorActingStartedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ActingIntegrationEvents';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { ActingStartedEvent } from '@Contexts/Accounts/Domain/ActingSession/ActingSessionEvents';

/**
 * Tells what an administrator's start of acting as an account means to the others, in Accounts' published language (ADR 125):
 * Notifications emails the account that an administrator of Port Ouvert acts on it, until when and why; Backoffice writes the
 * decision to the audit log, the reason as its note. Durable with the session, in the same transaction (the outbox).
 */
export class ActingStartedHandler extends EventHandler<ActingStartedEvent> {
  async execute(event: ActingStartedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { sessionId, administratorId, accountId, reason, startedAt, endsAt } = event.payload;
    publishIntegrationEvent(
      AdministratorActingStartedIntegrationEvent.set({ id: sessionId, accountId, reason, startedAt, endsAt }),
      context,
    );
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'acting-started',
        subjectId: accountId,
        adminId: administratorId,
        note: reason,
        at: startedAt,
      }),
      context,
    );
    return Result.ok();
  }
}
