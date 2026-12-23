import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { VerificationDocumentFileView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { IAdministrators } from '@Contexts/Listings/Application/Ports/IAdministrators';

export type GetVerificationDocumentQuery = { listingId: string; documentId: string };

/**
 * A verification document's bytes, with their type, as the administrator who decides reads them (feature 106). Nobody else reads them
 * back, the host who sent them included; a document discarded at the decision is gone, and does not exist.
 */
export class GetVerificationDocumentQueryHandler extends QueryHandler<
  IListingQueries,
  GetVerificationDocumentQuery,
  IResult<VerificationDocumentFileView>
> {
  constructor(
    queries: IListingQueries,
    private readonly administrators: IAdministrators,
  ) {
    super(queries);
  }

  /** Only an administrator asks this (hardening PR 17: an administrator's check is the guard's, before anything is read). */
  protected async guard(_: unknown, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Listings', 'Only an administrator reads a verification document'));
    }
    return Result.ok();
  }

  async execute(
    { listingId, documentId }: GetVerificationDocumentQuery,
    _context: ExecutionContext,
  ): Promise<IResult<VerificationDocumentFileView>> {
    const file = await this.queries.findVerificationDocumentFile(listingId, documentId);
    if (!file) return Result.fail(new NotFoundException('Listings', 'Verification document not found'));
    return Result.ok(file);
  }
}
