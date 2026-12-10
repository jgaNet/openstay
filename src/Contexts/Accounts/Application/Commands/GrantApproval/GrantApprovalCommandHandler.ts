import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { refuseDelegated } from '@Contexts/Accounts/Application/PersonOnly';
import { Clock } from '@SharedKernel/Application/Clock';

import { IApprovals } from '@Contexts/Accounts/Application/Ports/IApprovals';

import { GrantApprovalCommandEvent } from './GrantApprovalCommandEvent';

/**
 * The person grants an approval (ADR 100): the aggregate refuses anyone else's, one expired, and one granted or used already.
 * The command is a page's, under the person's own session: no tool exposes it, and the API declines an agent's token (ADR 104).
 */
export class GrantApprovalCommandHandler extends CommandHandler<GrantApprovalCommandEvent> {
  constructor(
    private readonly approvals: IApprovals,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: GrantApprovalCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;
    const person = refuseDelegated(context);
    if (person.isFailure()) return person;

    const approval = await this.approvals.findById(payload.approvalId);
    if (!approval) {
      return Result.fail(new NotFoundException('Accounts', 'No such approval', { approvalId: payload.approvalId }));
    }

    const granted = approval.grant({ by: by.data, at: this.clock() });
    if (granted.isFailure()) return granted;

    const saved = await this.approvals.save(approval);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(approval, context);
    return Result.ok();
  }
}
