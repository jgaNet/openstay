import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { VerificationRefusalReason } from '@Contexts/Listings/Domain/Listing/VerificationRefusalReason';
import { IAdministrators } from '@Contexts/Listings/Application/Ports/IAdministrators';
import { IVerificationDocumentFiles } from '@Contexts/Listings/Application/Ports/IVerificationDocumentFiles';

import { IApprovals } from '@Contexts/Listings/Application/Ports/IApprovals';
import { runOnApproval } from '@SharedKernel/Application/Approvals';
import { digestOfVerificationRequest } from '@Contexts/Listings/Domain/Listing/ModeratedListingDigest';

import { RefuseListingVerificationCommandEvent } from './RefuseListingVerificationCommandEvent';

/**
 * Refuses the verification request pending on a listing when an administrator asks and says why (feature 106). Only an administrator
 * refuses: Accounts decides who is one, through the port (ADR 3, ADR 73); the listing refuses a reason outside 1 to 500 characters and
 * a listing with no request pending. The documents' bytes are deleted in the same transaction as the decision, as the storm decided.
 */
export class RefuseListingVerificationCommandHandler extends CommandHandler<RefuseListingVerificationCommandEvent> {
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
    operation: IOperation<RefuseListingVerificationCommandEvent>,
  ): Promise<IOperation<RefuseListingVerificationCommandEvent>> {
    return runOnApproval(
      operation,
      this.approvals,
      'RefuseListingVerification',
      { id: operation.event.payload.listingId, arguments: { reason: operation.event.payload.reason } },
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

  protected async guard(
    _: RefuseListingVerificationCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Listings', 'Only an administrator refuses a verification request'));
    }
    return Result.ok();
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: RefuseListingVerificationCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute(
    { payload }: RefuseListingVerificationCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const reason = VerificationRefusalReason.create(payload.reason);
    if (reason.isFailure()) return reason;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const refused = listing.refuseVerification(reason.data, by.data, this.clock());
    if (refused.isFailure()) return refused;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    await this.files.delete(refused.data.discardedDocumentIds);

    this.publishDomainEvents(listing, context);
    return Result.ok({ id: payload.listingId, refusedAt: listing.verificationRefusal?.at.toISOString() ?? null });
  }
}
