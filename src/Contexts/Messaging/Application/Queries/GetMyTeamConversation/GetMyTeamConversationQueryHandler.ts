import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITeamConversationQueries } from '@Contexts/Messaging/Domain/TeamConversation/Ports/ITeamConversationQueries';
import { TeamConversationView } from '@Contexts/Messaging/Domain/TeamConversation/TeamConversationReadModels';

/** A message as the account reads it: who of the team wrote it is the team's, never the account's to read. */
export type MyTeamMessageView = Omit<TeamConversationView['messages'][number], 'senderId'>;

/** The account's conversation with the team, or null where there is none yet, with the team's messages it has not read. */
export interface MyTeamConversationView {
  id: string | null;
  messages: MyTeamMessageView[];
  unread: number;
}

/** The caller's conversation with the Port Ouvert team (ADR 133): the team's messages say only that the team wrote them. */
export class GetMyTeamConversationQueryHandler extends QueryHandler<
  ITeamConversationQueries,
  Record<string, never>,
  IResult<MyTeamConversationView>
> {
  async execute(_: Record<string, never>, context: ExecutionContext): Promise<IResult<MyTeamConversationView>> {
    const by = requireSignedIn(context, 'Messaging');
    if (by.isFailure()) return Result.fail(by.error);

    const view = await this.queries.findByAccount(by.data.value);
    if (!view) return Result.ok({ id: null, messages: [], unread: 0 });
    return Result.ok({
      id: view.id,
      messages: view.messages.map(({ senderId: _sender, ...each }) => each),
      unread: view.unread,
    });
  }
}
