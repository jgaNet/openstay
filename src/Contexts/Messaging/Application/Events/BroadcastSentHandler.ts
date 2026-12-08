import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { BroadcastSentEvent } from '@Contexts/Messaging/Domain/Broadcast/BroadcastEvents';

/**
 * The policy on a message to a group (ADR 132): the administrator's decision is said to the audit log as AdministratorDecided, once per
 * broadcast whatever the number of accounts it reached, its subject the broadcast, its note the audience and how many accounts it reached.
 */
export class BroadcastSentHandler extends EventHandler<BroadcastSentEvent> {
  async execute(event: BroadcastSentEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    const chosen = p.kind === 'accounts' ? ` (${p.accountIds.join(', ')})` : '';
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'accounts-messaged',
        subjectId: p.broadcastId,
        adminId: p.adminId,
        note: `${p.kind}${chosen}: ${p.recipients} account(s)`,
        at: p.sentAt,
      }),
      context,
    );
    return Result.ok();
  }
}
