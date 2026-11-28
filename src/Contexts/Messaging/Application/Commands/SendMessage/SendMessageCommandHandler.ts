import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { MessageText } from '@Contexts/Messaging/Domain/Conversation/MessageText';
import { IConversationRepository } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationRepository';
import { accessOf } from '@Contexts/Messaging/Application/ConversationAccess';
import { IListingHosts } from '@Contexts/Messaging/Application/Ports/IListingHosts';

import { SendMessageCommandEvent } from './SendMessageCommandEvent';

/**
 * The traveller, the listing's host or a manager of its organisation writes in a conversation. A viewer is refused; to anyone else
 * the conversation does not exist. A manager's message has the manager's own id as its sender. The uploads it attaches are the caller's own,
 * not attached to a message yet; any other is refused, and so is the message with it.
 */
export class SendMessageCommandHandler extends CommandHandler<SendMessageCommandEvent> {
  constructor(
    private readonly conversations: IConversationRepository,
    private readonly listings: IListingHosts,
    private readonly clock: Clock = () => new Date(),
  ) {
    super();
  }

  async execute({ payload }: SendMessageCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Messaging');
    if (by.isFailure()) return by;

    const text = MessageText.create(payload.text);
    if (text.isFailure()) return text;

    const conversation = await this.conversations.findById(payload.conversationId);
    if (!conversation) return Result.fail(new NotFoundException('Messaging', 'Conversation not found'));

    const facts = await this.listings.findListing(conversation.listingId, by.data.value);
    if (!facts) return Result.fail(new NotFoundException('Messaging', 'Conversation not found'));

    const sent = conversation.send(accessOf(facts, by.data), text.data, this.clock(), payload.attachmentIds ?? []);
    if (sent.isFailure()) return sent;

    const saved = await this.conversations.save(conversation);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(conversation, context);
    return Result.ok();
  }
}
