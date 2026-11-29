import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { VerificationNote } from '@Contexts/Listings/Domain/Listing/VerificationNote';
import { IAdministrators } from '@Contexts/Listings/Application/Ports/IAdministrators';
import { IVerificationDocumentFiles } from '@Contexts/Listings/Application/Ports/IVerificationDocumentFiles';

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
  ) {
    super();
  }

  protected async guard(_: VerifyListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Listings', 'Only an administrator verifies a listing'));
    }
    return Result.ok();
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
