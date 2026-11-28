import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { UnreadMessagesView } from '@Contexts/Messaging/Domain/Conversation/ConversationReadModels';
import { IConversationQueries } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationQueries';
import { conversationsReadBy } from '@Contexts/Messaging/Application/ReadableConversations';
import { IListingHosts } from '@Contexts/Messaging/Application/Ports/IListingHosts';

/** The unread messages of the caller in all the conversations the caller may read: the sum of their unread counts. */
export class GetUnreadMessagesQueryHandler extends QueryHandler<
  IConversationQueries,
  Record<string, never>,
  IResult<UnreadMessagesView>
> {
  constructor(
    queries: IConversationQueries,
    private readonly listings: IListingHosts,
  ) {
    super(queries);
  }

  async execute(_: Record<string, never>, context: ExecutionContext): Promise<IResult<UnreadMessagesView>> {
    const by = requireSignedIn(context, 'Messaging');
    if (by.isFailure()) return Result.fail(by.error);

    const conversations = await conversationsReadBy(by.data.value, this.queries, this.listings);
    return Result.ok({ total: conversations.reduce((sum, each) => sum + each.unread, 0) });
  }
}
