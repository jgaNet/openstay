import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { refuseDelegated } from '@Contexts/Accounts/Application/PersonOnly';
import { Clock } from '@SharedKernel/Application/Clock';

import { IApprovals } from '@Contexts/Accounts/Application/Ports/IApprovals';

import { RefuseApprovalCommandEvent } from './RefuseApprovalCommandEvent';

/**
 * The person refuses an approval (ADR 119), for good: the aggregate refuses anyone else's, one expired, one granted or one refused
 * already. Every operation then called with it is refused, ApprovalRefused. The command is a page's, as granting is.
 */
export class RefuseApprovalCommandHandler extends CommandHandler<RefuseApprovalCommandEvent> {
  constructor(
    private readonly approvals: IApprovals,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: RefuseApprovalCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;
    const person = refuseDelegated(context);
    if (person.isFailure()) return person;

    const approval = await this.approvals.findById(payload.approvalId);
    if (!approval) {
      return Result.fail(new NotFoundException('Accounts', 'No such approval', { approvalId: payload.approvalId }));
    }

    const refused = approval.refuse({ by: by.data, at: this.clock() });
    if (refused.isFailure()) return refused;

    const saved = await this.approvals.save(approval);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(approval, context);
    return Result.ok();
  }
}
