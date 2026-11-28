import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { AttachmentFileView } from '@Contexts/Messaging/Domain/Conversation/ConversationReadModels';
import { IConversationQueries } from '@Contexts/Messaging/Domain/Conversation/Ports/IConversationQueries';
import { IAttachmentFiles } from '@Contexts/Messaging/Application/Ports/IAttachmentFiles';
import { IListingHosts } from '@Contexts/Messaging/Application/Ports/IListingHosts';

export type GetAttachmentQuery = { id: string };

/**
 * An upload's bytes, as uploaded. Once it is attached, the conversation's readers download it: the traveller, the listing's host, and
 * the owner, managers and viewers of its organisation. Until then only its uploader does. To anyone else it does not exist.
 */
export class GetAttachmentQueryHandler extends QueryHandler<
  IConversationQueries,
  GetAttachmentQuery,
  IResult<AttachmentFileView>
> {
  constructor(
    queries: IConversationQueries,
    private readonly listings: IListingHosts,
    private readonly files: IAttachmentFiles,
  ) {
    super(queries);
  }

  async execute({ id }: GetAttachmentQuery, context: ExecutionContext): Promise<IResult<AttachmentFileView>> {
    const by = requireSignedIn(context, 'Messaging');
    if (by.isFailure()) return Result.fail(by.error);
    const caller = by.data;
    const notFound = Result.fail(new NotFoundException('Messaging', 'Attachment not found'));

    const record = await this.queries.findAttachmentRecord(id);
    if (!record) return notFound;
    // A file attached to a message an upheld report hid is not served to anyone, its uploader included.
    if (record.messageHidden) return notFound;

    if (record.messageId === null) {
      if (record.uploaderId !== caller.value) return notFound;
    } else {
      const facts = await this.listings.findListing(record.listingId, caller.value);
      const reads =
        facts !== null &&
        (record.travellerId === caller.value ||
          facts.hostId === caller.value ||
          facts.managesOrganisation ||
          facts.viewsOrganisation);
      if (!reads) return notFound;
    }

    const file = await this.files.find(id);
    if (!file) return notFound;
    return Result.ok({ type: file.type, bytes: file.bytes });
  }
}
