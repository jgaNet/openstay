import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ApprovalGrantedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ApprovalIntegrationEvents';

import { ApprovalRetriedEvent } from '@Contexts/Accounts/Domain/Approval/ApprovalEvents';

/**
 * A retried approval is announced as granted again (ADR 119): the context that owns the operation hears the same words as at the
 * grant, and runs it once more. A new message, under a new id: the earlier delivery was handled already.
 */
export class ApprovalRetriedHandler extends EventHandler<ApprovalRetriedEvent> {
  async execute(event: ApprovalRetriedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { approvalId, accountId, clientId, operation, intentionId, arguments: args } = event.payload;
    publishIntegrationEvent(
      ApprovalGrantedIntegrationEvent.set({ approvalId, accountId, clientId, operation, intentionId, arguments: args }),
      context,
    );
    return Result.ok();
  }
}
