import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IConversationRepository } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationRepository';
import { accessOf } from '@Contexts/Messaging/Application/ConversationAccess';
import { IAttachmentFiles } from '@Contexts/Messaging/Application/Ports/IAttachmentFiles';
import { IListingHosts } from '@Contexts/Messaging/Application/Ports/IListingHosts';

import { UploadAttachmentCommandEvent } from './UploadAttachmentCommandEvent';

/**
 * Whoever writes in a conversation uploads a file to it. The conversation checks the name and the bytes and reads the type from them;
 * the bytes go to the file store and the upload to the conversation, in one transaction. The answer is the upload's id, type and size.
 */
export class UploadAttachmentCommandHandler extends CommandHandler<UploadAttachmentCommandEvent> {
  constructor(
    private readonly conversations: IConversationRepository,
    private readonly listings: IListingHosts,
    private readonly files: IAttachmentFiles,
  ) {
    super();
  }

  async execute({ payload }: UploadAttachmentCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Messaging');
    if (by.isFailure()) return by;

    const conversation = await this.conversations.findById(payload.conversationId);
    if (!conversation) return Result.fail(new NotFoundException('Messaging', 'Conversation not found'));

    const facts = await this.listings.findListing(conversation.listingId, by.data.value);
    if (!facts) return Result.fail(new NotFoundException('Messaging', 'Conversation not found'));

    const uploaded = conversation.upload(accessOf(facts, by.data), { name: payload.name, bytes: payload.bytes });
    if (uploaded.isFailure()) return uploaded;

    await this.files.put(uploaded.data.id, { type: uploaded.data.type, bytes: payload.bytes });
    const saved = await this.conversations.save(conversation);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(conversation, context);
    return Result.ok({ id: uploaded.data.id, type: uploaded.data.type, size: uploaded.data.size });
  }
}
