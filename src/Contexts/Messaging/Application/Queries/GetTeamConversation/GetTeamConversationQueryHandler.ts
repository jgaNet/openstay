import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { TeamConversationNotVisible } from '@Contexts/Messaging/Domain/TeamConversation/TeamConversation';
import { ITeamConversationQueries } from '@Contexts/Messaging/Domain/TeamConversation/Ports/ITeamConversationQueries';
import { TeamConversationView } from '@Contexts/Messaging/Domain/TeamConversation/TeamConversationReadModels';
import { NotAnAdministrator } from '@Contexts/Messaging/Domain/TeamConversation/TeamConversationExceptions';
import { IAccountDirectory } from '@Contexts/Messaging/Application/Ports/IAccountDirectory';

/** One team conversation as the team reads it: who wrote each message, and the email of its account (null once closed). */
export type TeamConversationForTeamView = TeamConversationView & { email: string | null };

/** One conversation with the team, by id, as the administrators read it (ADR 132). Only an administrator reads it. */
export class GetTeamConversationQueryHandler extends QueryHandler<
  ITeamConversationQueries,
  { id: string },
  IResult<TeamConversationForTeamView>
> {
  constructor(
    queries: ITeamConversationQueries,
    private readonly accounts: IAccountDirectory,
  ) {
    super(queries);
  }

  async execute({ id }: { id: string }, context: ExecutionContext): Promise<IResult<TeamConversationForTeamView>> {
    const by = requireSignedIn(context, 'Messaging');
    if (by.isFailure()) return Result.fail(by.error);
    if (!(await this.accounts.isAdministrator(by.data.value))) return Result.fail(new NotAnAdministrator());

    const view = await this.queries.findForTeam(id);
    if (!view) return Result.fail(new TeamConversationNotVisible());
    const emails = await this.accounts.emailsOf([view.accountId]);
    return Result.ok({ ...view, email: emails.get(view.accountId) ?? null });
  }
}
