import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { UnreadMessagesView } from '@Contexts/Messaging/Domain/Conversation/ConversationReadModels';
import { IConversationQueries } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationQueries';
import { conversationsReadBy } from '@Contexts/Messaging/Application/ReadableConversations';
import { IListingHosts } from '@Contexts/Messaging/Application/Ports/IListingHosts';
import { ITeamConversationQueries } from '@Contexts/Messaging/Domain/TeamConversation/Ports/ITeamConversationQueries';

/**
 * The unread messages of the caller in all the conversations the caller may read: the sum of their unread counts, the team's messages
 * in the caller's conversation with the team among them (ADR 132).
 */
export class GetUnreadMessagesQueryHandler extends QueryHandler<
  IConversationQueries,
  Record<string, never>,
  IResult<UnreadMessagesView>
> {
  constructor(
    queries: IConversationQueries,
    private readonly listings: IListingHosts,
    private readonly team: ITeamConversationQueries,
  ) {
    super(queries);
  }

  async execute(_: Record<string, never>, context: ExecutionContext): Promise<IResult<UnreadMessagesView>> {
    const by = requireSignedIn(context, 'Messaging');
    if (by.isFailure()) return Result.fail(by.error);

    const conversations = await conversationsReadBy(by.data.value, this.queries, this.listings);
    const team = await this.team.findByAccount(by.data.value);
    return Result.ok({ total: conversations.reduce((sum, each) => sum + each.unread, 0) + (team?.unread ?? 0) });
  }
}
