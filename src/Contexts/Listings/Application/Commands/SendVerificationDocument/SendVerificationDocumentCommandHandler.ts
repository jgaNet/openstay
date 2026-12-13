import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { VerificationDocumentKind } from '@Contexts/Listings/Domain/Listing/VerificationDocumentKind';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IVerificationDocumentFiles } from '@Contexts/Listings/Application/Ports/IVerificationDocumentFiles';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { SendVerificationDocumentCommandEvent } from './SendVerificationDocumentCommandEvent';

/**
 * The host, or a manager of its organisation, sends a document for the listing's verification (feature 106). The listing checks who
 * sends it, the kind, the name and the bytes, and reads the type from them; the bytes go to the file store under the document's id and
 * the document to the listing, in one transaction, at Port Ouvert's time; the bytes of a document it replaces are deleted with it. The
 * answer is the document as it is kept.
 */
export class SendVerificationDocumentCommandHandler extends CommandHandler<SendVerificationDocumentCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
    private readonly files: IVerificationDocumentFiles,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(
    { payload }: SendVerificationDocumentCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const kind = VerificationDocumentKind.create(payload.kind);
    if (kind.isFailure()) return kind;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const sent = listing.sendVerificationDocument(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      kind.data,
      { name: payload.name, bytes: payload.bytes },
      this.clock(),
    );
    if (sent.isFailure()) return sent;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    if (sent.data.replacedDocumentId !== null) await this.files.delete([sent.data.replacedDocumentId]);
    await this.files.put(sent.data.document.id, { type: sent.data.document.type, bytes: payload.bytes });

    this.publishDomainEvents(listing, context);
    const { id, kind: kindName, name, type, size, sentAt } = sent.data.document;
    return Result.ok({ id, kind: kindName, name, type, size, sentAt });
  }
}
