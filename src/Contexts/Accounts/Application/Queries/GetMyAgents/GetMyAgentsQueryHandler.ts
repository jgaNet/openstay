import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAgentAccessQueries } from '@Contexts/Accounts/Domain/AgentAccess/Ports/IAgentAccessQueries';
import { AgentAccessView } from '@Contexts/Accounts/Domain/AgentAccess/AgentAccessReadModels';

/** The agents that act, or acted, for the signed-in account, the most recently used first (ADR 104). */
export class GetMyAgentsQueryHandler extends QueryHandler<IAgentAccessQueries, void, IResult<AgentAccessView[]>> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<AgentAccessView[]>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    return Result.ok(await this.queries.findViewsOf(by.data.value));
  }
}
