import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { VerificationNote } from '@Contexts/Listings/Domain/Listing/VerificationNote';
import { IAdministrators } from '@Contexts/Listings/Application/Ports/IAdministrators';
import { IVerificationDocumentFiles } from '@Contexts/Listings/Application/Ports/IVerificationDocumentFiles';

import { IApprovals } from '@Contexts/Listings/Application/Ports/IApprovals';
import { runOnApproval } from '@SharedKernel/Application/Approvals';
import { digestOfVerificationRequest } from '@Contexts/Listings/Domain/Listing/ModeratedListingDigest';

import { VerifyListingCommandEvent } from './VerifyListingCommandEvent';

/**
 * Verifies a listing when an administrator asks and says what was checked. Only an administrator verifies: Accounts decides who is
 * one, through the port (ADR 3, ADR 73); the aggregate refuses an archived listing and one already verified. A verification request
 * pending on the listing is closed by it, and the bytes of its documents are deleted in the same transaction (feature 106).
 */
export class VerifyListingCommandHandler extends CommandHandler<VerifyListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly administrators: IAdministrators,
    private readonly files: IVerificationDocumentFiles,
    private readonly clock: Clock,
    private readonly approvals: IApprovals,
  ) {
    super();
  }

  /** A decision asked with an approval (ADR 117) uses it first, for the verification as it is now, and gives it back when refused. */
  override async handle(
    operation: IOperation<VerifyListingCommandEvent>,
  ): Promise<IOperation<VerifyListingCommandEvent>> {
    return runOnApproval(
      operation,
      this.approvals,
      'VerifyListing',
      { id: operation.event.payload.listingId, arguments: { note: operation.event.payload.note } },
      async () => {
        const listing = await this.listings.findById(operation.event.payload.listingId);
        return listing
          ? digestOfVerificationRequest({
              id: operation.event.payload.listingId,
              verificationRequestedAt: listing.verificationRequestedAt,
              documentIds: listing.verificationDocuments.map(each => each.id),
            })
          : '';
      },
      this.clock(),
      each => super.handle(each),
    );
  }

  protected async guard(_: VerifyListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Listings', 'Only an administrator verifies a listing'));
    }
    return Result.ok();
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: VerifyListingCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute({ payload }: VerifyListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const note = VerificationNote.create(payload.note);
    if (note.isFailure()) return note;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const verified = listing.verify(note.data, by.data, this.clock());
    if (verified.isFailure()) return verified;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    if (verified.data.discardedDocumentIds.length > 0) await this.files.delete(verified.data.discardedDocumentIds);

    this.publishDomainEvents(listing, context);
    return Result.ok({ id: payload.listingId, verifiedAt: listing.verifiedAt?.toISOString() ?? null });
  }
}
