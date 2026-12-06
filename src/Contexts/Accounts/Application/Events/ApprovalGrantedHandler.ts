import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ApprovalGrantedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ApprovalIntegrationEvents';

import { ApprovalGrantedEvent } from '@Contexts/Accounts/Domain/Approval/ApprovalEvents';

/**
 * Translates the person's grant into Accounts' published language (ADR 119): the context that owns the operation hears that it
 * was granted, with what it runs with, and runs it. Accounts knows no operation. It runs in a transaction of its own, and the
 * integration event is durable with it.
 */
export class ApprovalGrantedHandler extends EventHandler<ApprovalGrantedEvent> {
  async execute(event: ApprovalGrantedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { approvalId, accountId, clientId, operation, intentionId, arguments: args } = event.payload;
    publishIntegrationEvent(
      ApprovalGrantedIntegrationEvent.set({ approvalId, accountId, clientId, operation, intentionId, arguments: args }),
      context,
    );
    return Result.ok();
  }
}
