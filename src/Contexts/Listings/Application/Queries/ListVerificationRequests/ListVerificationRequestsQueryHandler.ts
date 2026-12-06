import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { VerificationRequestToDecide } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { IAdministrators } from '@Contexts/Listings/Application/Ports/IAdministrators';
import { digestOfVerificationRequest } from '@Contexts/Listings/Domain/Listing/ModeratedListingDigest';
import { verificationsPage } from '@Contexts/Listings/Application/ListingPages';

export type ListVerificationRequestsQuery = Record<string, never>;

/**
 * The queue: every verification request pending, the oldest first (feature 106). Only an administrator reads it (ADR 3, ADR 73).
 * Each carries the digest an approval of its decision binds, and the page where its documents are read (ADR 117).
 */
export class ListVerificationRequestsQueryHandler extends QueryHandler<
  IListingQueries,
  ListVerificationRequestsQuery,
  IResult<VerificationRequestToDecide[]>
> {
  constructor(
    queries: IListingQueries,
    private readonly administrators: IAdministrators,
    private readonly site: string = '',
  ) {
    super(queries);
  }

  async execute(
    _: ListVerificationRequestsQuery,
    context: ExecutionContext,
  ): Promise<IResult<VerificationRequestToDecide[]>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Listings', 'Only an administrator reads the verification requests'));
    }

    const requests = await this.queries.findPendingVerificationRequests();
    return Result.ok(
      requests.map(request => ({
        ...request,
        digest: digestOfVerificationRequest({
          id: request.listingId,
          verificationRequestedAt: request.requestedAt,
          documentIds: request.documents.map(each => each.id),
        }),
        documentsPage: verificationsPage(this.site, request.listingId),
      })),
    );
  }
}
