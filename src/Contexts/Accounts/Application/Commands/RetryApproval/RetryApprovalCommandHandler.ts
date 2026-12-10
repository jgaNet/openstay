import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { refuseDelegated } from '@Contexts/Accounts/Application/PersonOnly';
import { Clock } from '@SharedKernel/Application/Clock';

import { IApprovals } from '@Contexts/Accounts/Application/Ports/IApprovals';

import { RetryApprovalCommandEvent } from './RetryApprovalCommandEvent';

/**
 * The person tries an approval's operation again (ADR 119): a failed approval, after a rule refused its operation, or a granted one
 * never settled. The aggregate refuses anyone else's, one refused, executed, not granted or expired; it records `ApprovalRetried`,
 * which announces the grant again, and the context that owns the operation runs it once more.
 */
export class RetryApprovalCommandHandler extends CommandHandler<RetryApprovalCommandEvent> {
  constructor(
    private readonly approvals: IApprovals,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: RetryApprovalCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;
    const person = refuseDelegated(context);
    if (person.isFailure()) return person;

    const approval = await this.approvals.findById(payload.approvalId);
    if (!approval) {
      return Result.fail(new NotFoundException('Accounts', 'No such approval', { approvalId: payload.approvalId }));
    }

    const retried = approval.retry({ by: by.data, at: this.clock() });
    if (retried.isFailure()) return retried;

    const saved = await this.approvals.save(approval);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(approval, context);
    return Result.ok();
  }
}
