import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ConversationSummaryView } from '@Contexts/Messaging/Domain/Conversation/ConversationReadModels';
import { IConversationQueries } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationQueries';
import { IListingHosts } from '@Contexts/Messaging/Application/Ports/IListingHosts';

/**
 * Every conversation the caller may read, as traveller, host, manager or viewer, the one with the latest message first.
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

    const listingIds = await this.listings.findListingsOf(by.data.value);
    const summaries = await this.queries.findSummaries(by.data.value, listingIds);
    const hosts = await this.listings.findHosts([...new Set(summaries.map(each => each.listingId))]);

    return Result.ok(
      summaries.flatMap(each => {
        const hostId = hosts.get(each.listingId);
        return hostId === undefined ? [] : [{ ...each, hostId }];
      }),
    );
  }
}
