import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { ReportReason } from '@Contexts/Messaging/Domain/Conversation/ReportReason';
import { IConversationRepository } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationRepository';
import { accessOf } from '@Contexts/Messaging/Application/ConversationAccess';
import { IListingHosts } from '@Contexts/Messaging/Application/Ports/IListingHosts';

import { ReportMessageCommandEvent } from './ReportMessageCommandEvent';

/**
 * The caller reports a message of a conversation they read, written from the other side of it: from then on they no longer read it.
 * A message that is not there, or in a conversation the caller does not read, does not exist. The result is the report's id.
 */
export class ReportMessageCommandHandler extends CommandHandler<ReportMessageCommandEvent> {
  constructor(
    private readonly conversations: IConversationRepository,
    private readonly listings: IListingHosts,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ReportMessageCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Messaging');
    if (by.isFailure()) return by;

    const conversation = await this.conversations.findByMessageId(payload.messageId);
    if (!conversation) return Result.fail(new NotFoundException('Messaging', 'Message not found'));

    const facts = await this.listings.findListing(conversation.listingId, by.data.value);
    if (!facts) return Result.fail(new NotFoundException('Messaging', 'Message not found'));

    const reason = ReportReason.create(payload.reason);
    if (reason.isFailure()) return reason;

    const reported = conversation.report(accessOf(facts, by.data), payload.messageId, reason.data, this.clock());
    if (reported.isFailure()) return reported;

    const saved = await this.conversations.save(conversation);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(conversation, context);
    return Result.ok({ id: reported.data });
  }
}
