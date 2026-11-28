import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IConversationRepository } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationRepository';
import { accessOf } from '@Contexts/Messaging/Application/ConversationAccess';
import { IListingHosts } from '@Contexts/Messaging/Application/Ports/IListingHosts';

import { MarkConversationReadCommandEvent } from './MarkConversationReadCommandEvent';

/**
 * The caller marks a conversation they read as read: the messages in it so far are read for them, and for nobody else. To anyone who
 * does not read it, the conversation does not exist.
 */
export class MarkConversationReadCommandHandler extends CommandHandler<MarkConversationReadCommandEvent> {
  constructor(
    private readonly conversations: IConversationRepository,
    private readonly listings: IListingHosts,
  ) {
    super();
  }

  async execute({ payload }: MarkConversationReadCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Messaging');
    if (by.isFailure()) return by;

    const conversation = await this.conversations.findById(payload.conversationId);
    if (!conversation) return Result.fail(new NotFoundException('Messaging', 'Conversation not found'));

    const facts = await this.listings.findListing(conversation.listingId, by.data.value);
    if (!facts) return Result.fail(new NotFoundException('Messaging', 'Conversation not found'));

    const marked = conversation.markReadBy(accessOf(facts, by.data));
    if (marked.isFailure()) return marked;

    const saved = await this.conversations.save(conversation);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(conversation, context);
    return Result.ok();
  }
}
