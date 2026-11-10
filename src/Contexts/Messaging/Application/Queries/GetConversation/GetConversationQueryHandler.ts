import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ContactDetails } from '@Contexts/Messaging/Domain/Conversation/ContactDetails';
import { ConversationView, ShownMessageView } from '@Contexts/Messaging/Domain/Conversation/ConversationReadModels';
import { IConversationQueries } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationQueries';
import { IListingHosts } from '@Contexts/Messaging/Application/Ports/IListingHosts';
import { IPaidBookings } from '@Contexts/Messaging/Application/Ports/IPaidBookings';

export type GetConversationQuery = { id: string };

/**
 * A conversation with its messages in the order sent. The traveller, the listing's host and the owner, managers and viewers of its
 * organisation read it, with the contact details of others' messages held back until a stay is paid; to anyone else it does not exist, the same as an id that is not there.
 */
export class GetConversationQueryHandler extends QueryHandler<
  IConversationQueries,
  GetConversationQuery,
  IResult<ConversationView>
> {
  constructor(
    queries: IConversationQueries,
    private readonly listings: IListingHosts,
    private readonly paid: IPaidBookings,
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

    // A message the caller reported is left out of what they read; everyone else still reads it.
    const reported = new Set(await this.queries.findReportedMessageIds(record.id, caller.value));
    record.messages = record.messages.filter(each => !reported.has(each.id));

    // Masking is a view: until a stay of the traveller at the listing is paid, others' messages are shown without contact details.
    const held = record.messages.map(each => ContactDetails.in(each.text).heldBack());
    const hides = record.messages.some((each, index) => each.senderId !== caller.value && held[index] !== each.text);
    const lifted = hides && (await this.paid.hasPaid(record.travellerId, record.listingId));
    const messages: ShownMessageView[] = record.messages.map((each, index) => {
      const masked = hides && !lifted && each.senderId !== caller.value && held[index] !== each.text;
      return { ...each, text: masked ? held[index] : each.text, masked };
    });

    return Result.ok({ ...record, hostId: facts.hostId, messages });
  }
}
