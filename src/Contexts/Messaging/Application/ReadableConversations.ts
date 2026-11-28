import { ConversationSummaryView } from '@Contexts/Messaging/Domain/Conversation/ConversationReadModels';
import { IConversationQueries } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationQueries';
import { IListingHosts } from '@Contexts/Messaging/Application/Ports/IListingHosts';

/**
 * Every conversation the caller may read, as traveller, host, manager or viewer, the latest message first, each with its unread
 * count for the caller. A conversation whose listing has no host is not among them. The list and the unread total both read it.
 */
export async function conversationsReadBy(
  caller: string,
  queries: IConversationQueries,
  listings: IListingHosts,
): Promise<ConversationSummaryView[]> {
  const listingIds = await listings.findListingsOf(caller);
  const summaries = await queries.findSummaries(caller, listingIds);
  const hosts = await listings.findHosts([...new Set(summaries.map(each => each.listingId))]);

  return summaries.flatMap(each => {
    const hostId = hosts.get(each.listingId);
    return hostId === undefined ? [] : [{ ...each, hostId }];
  });
}
