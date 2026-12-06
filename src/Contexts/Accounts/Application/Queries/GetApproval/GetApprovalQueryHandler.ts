import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { IApprovalQueries } from '@Contexts/Accounts/Domain/Approval/Ports/IApprovalQueries';
import { ApprovalView } from '@Contexts/Accounts/Domain/Approval/ApprovalReadModels';

/**
 * One approval of the signed-in account's, where it stands now (ADR 119): its state, the time of each step, the operation's result
 * or the rule that refused it. Another account's approval is not found, as one that does not exist.
 */
export class GetApprovalQueryHandler extends QueryHandler<
  IApprovalQueries,
  { approvalId: string },
  IResult<ApprovalView>
> {
  constructor(
    queries: IApprovalQueries,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute({ approvalId }: { approvalId: string }, context: ExecutionContext): Promise<IResult<ApprovalView>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    const view = await this.queries.findViewOf(approvalId, by.data.value, this.clock());
    if (!view) return Result.fail(new NotFoundException('Accounts', 'No such approval', { approvalId }));
    return Result.ok(view);
  }
}
