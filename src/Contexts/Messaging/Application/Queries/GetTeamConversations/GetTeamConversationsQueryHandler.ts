import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITeamConversationQueries } from '@Contexts/Messaging/Domain/TeamConversation/Ports/ITeamConversationQueries';
import { TeamConversationSummaryView } from '@Contexts/Messaging/Domain/TeamConversation/TeamConversationReadModels';
import { NotAnAdministrator } from '@Contexts/Messaging/Domain/TeamConversation/TeamConversationExceptions';
import { IAccountDirectory } from '@Contexts/Messaging/Application/Ports/IAccountDirectory';

/** A team conversation in the administrators' list, with the email of its account (null once the account is closed). */
export type TeamConversationListItem = TeamConversationSummaryView & { email: string | null };

/** Every conversation with the team, the latest message first (ADR 132). Only an administrator reads it. */
export class GetTeamConversationsQueryHandler extends QueryHandler<
  ITeamConversationQueries,
  Record<string, never>,
  IResult<TeamConversationListItem[]>
> {
  constructor(
    queries: ITeamConversationQueries,
    private readonly accounts: IAccountDirectory,
  ) {
    super(queries);
  }

  async execute(_: Record<string, never>, context: ExecutionContext): Promise<IResult<TeamConversationListItem[]>> {
    const by = requireSignedIn(context, 'Messaging');
    if (by.isFailure()) return Result.fail(by.error);
    if (!(await this.accounts.isAdministrator(by.data.value))) return Result.fail(new NotAnAdministrator());

    const list = await this.queries.listForTeam();
    const emails = await this.accounts.emailsOf(list.map(each => each.accountId));
    return Result.ok(list.map(each => ({ ...each, email: emails.get(each.accountId) ?? null })));
  }
}
