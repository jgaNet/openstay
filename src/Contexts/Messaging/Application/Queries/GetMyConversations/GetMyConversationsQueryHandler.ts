import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ConversationSummaryView } from '@Contexts/Messaging/Domain/Conversation/ConversationReadModels';
import { IConversationQueries } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationQueries';
import { conversationsReadBy } from '@Contexts/Messaging/Application/ReadableConversations';
import { IListingHosts } from '@Contexts/Messaging/Application/Ports/IListingHosts';

/**
 * Every conversation the caller may read, as traveller, host, manager or viewer, the one with the latest message first, each with
 * the count of its messages unread for the caller.
 */
export class GetMyConversationsQueryHandler extends QueryHandler<
  IConversationQueries,
  Record<string, never>,
  IResult<ConversationSummaryView[]>
> {
  constructor(
    queries: IConversationQueries,
    private readonly listings: IListingHosts,
  ) {
    super(queries);
  }

  async execute(_: Record<string, never>, context: ExecutionContext): Promise<IResult<ConversationSummaryView[]>> {
    const by = requireSignedIn(context, 'Messaging');
    if (by.isFailure()) return Result.fail(by.error);

    return Result.ok(await conversationsReadBy(by.data.value, this.queries, this.listings));
  }
}
