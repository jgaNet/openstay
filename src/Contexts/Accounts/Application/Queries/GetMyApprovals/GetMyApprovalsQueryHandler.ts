import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { IApprovalQueries } from '@Contexts/Accounts/Domain/Approval/Ports/IApprovalQueries';
import { ApprovalView } from '@Contexts/Accounts/Domain/Approval/ApprovalReadModels';

/** The approvals asked of the signed-in account, the most recently requested first, each with where it stands now (ADR 100). */
export class GetMyApprovalsQueryHandler extends QueryHandler<IApprovalQueries, void, IResult<ApprovalView[]>> {
  constructor(
    queries: IApprovalQueries,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<ApprovalView[]>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    return Result.ok(await this.queries.findViewsOf(by.data.value, this.clock()));
  }
}
