import { awaitOperation, EventHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { StartActingAsCommandEvent } from '@Contexts/Accounts/Application/Commands/StartActingAs/StartActingAsCommandEvent';
import { ApprovalGrantedEvent, ApprovalRetriedEvent } from '@Contexts/Accounts/Domain/Approval/ApprovalEvents';
import { ApprovalArgumentsMissing } from '@Contexts/Accounts/Domain/Approval/ApprovalExceptions';
import { IApprovalUses } from '@Contexts/Accounts/Domain/Approval/Ports/IApprovalUses';

/** How long the reaction waits for the start it runs. */
const OUTCOME_TIMEOUT_MS = 30_000;

/**
 * Accounts' one operation that runs on an approval (ADR 158): an administrator's assistant asks to act as an account, and the
 * administrator grants it on the page. When the grant (or its retry) names `StartActingAs`, Accounts starts the session on the
 * account the approval names, for the reason it carries, as the administrator who granted it and the client that asked, as the MCP
 * transport would; the command uses the approval as it does when the assistant calls, so the session starts once, whoever calls
 * first, and settles the approval with its outcome. Any other operation is another context's: Accounts' translation into its
 * published language (ApprovalGrantedHandler) tells them.
 *
 * The command runs before the reaction's own transaction, which would hold the write turn the command needs (ADR 47); an approval
 * that carries no reason is settled failed here, as the command never ran on it.
 */
export class RunApprovedActingHandler extends EventHandler<ApprovalGrantedEvent | ApprovalRetriedEvent> {
  constructor(
    private readonly approvals: IApprovalUses,
    private readonly clock: Clock,
  ) {
    super();
  }

  override async handle(
    operation: IOperation<ApprovalGrantedEvent | ApprovalRetriedEvent>,
  ): Promise<IOperation<ApprovalGrantedEvent | ApprovalRetriedEvent>> {
    await this.run(operation.event, operation.context);
    return super.handle(operation);
  }

  /** The delivery, recorded in the reaction's own transaction once the operation ran: nothing else is saved here. */
  async execute(): Promise<IResult<unknown>> {
    return Result.ok();
  }

  private async run(event: ApprovalGrantedEvent | ApprovalRetriedEvent, context: ExecutionContext): Promise<void> {
    const { approvalId, accountId, clientId, operation, intentionId, arguments: args } = event.payload;
    if (operation !== 'StartActingAs') return;

    if (typeof args?.reason !== 'string') {
      const missing = new ApprovalArgumentsMissing(['reason']);
      await this.approvals.settle(
        approvalId,
        accountId,
        { status: 'failed', error: { name: missing.type, status: 422 } },
        this.clock(),
      );
      return;
    }
    const asAdministrator = new ExecutionContext({
      traceId: context.traceId,
      auth: { subjectId: accountId, role: Role.USER, ...(clientId ? { clientId } : {}) },
      eventBus: context.eventBus,
      unitOfWork: context.unitOfWork?.another(),
      logger: context.logger,
    });
    // The command uses the approval and settles it with its outcome, whatever it is.
    await awaitOperation(
      context.eventBus.publish(
        StartActingAsCommandEvent.set({ accountId: intentionId, reason: args.reason, approvalId }),
        asAdministrator,
      ),
      { timeoutMs: OUTCOME_TIMEOUT_MS },
    );
  }
}
