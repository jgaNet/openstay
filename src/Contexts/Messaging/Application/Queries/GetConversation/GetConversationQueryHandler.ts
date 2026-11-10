import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ConversationView } from '@Contexts/Messaging/Domain/Conversation/ConversationReadModels';
import { IConversationQueries } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationQueries';
import { IListingHosts } from '@Contexts/Messaging/Application/Ports/IListingHosts';

export type GetConversationQuery = { id: string };

/**
 * A conversation with its messages in the order sent. The traveller, the listing's host and the owner, managers and viewers of its
 * organisation read it; to anyone else it does not exist, the same as an id that is not there.
 */
export class GetConversationQueryHandler extends QueryHandler<
  IConversationQueries,
  GetConversationQuery,
  IResult<ConversationView>
> {
  constructor(
    queries: IConversationQueries,
    private readonly listings: IListingHosts,
  ) {
    super(queries);
  }

  async execute({ id }: GetConversationQuery, context: ExecutionContext): Promise<IResult<ConversationView>> {
    const by = requireSignedIn(context, 'Messaging');
    if (by.isFailure()) return Result.fail(by.error);
    const caller: Id = by.data;

    const record = await this.queries.findRecord(id);
    if (!record) return Result.fail(new NotFoundException('Messaging', 'Conversation not found'));

    const facts = await this.listings.findListing(record.listingId, caller.value);
    if (!facts) return Result.fail(new NotFoundException('Messaging', 'Conversation not found'));

    const reads =
      record.travellerId === caller.value ||
      facts.hostId === caller.value ||
      facts.managesOrganisation ||
      facts.viewsOrganisation;
    if (!reads) return Result.fail(new NotFoundException('Messaging', 'Conversation not found'));

    return Result.ok({ ...record, hostId: facts.hostId });
  }
}
