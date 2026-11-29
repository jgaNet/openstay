import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { VerificationRequestView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { IAdministrators } from '@Contexts/Listings/Application/Ports/IAdministrators';

export type ListVerificationRequestsQuery = Record<string, never>;

/** The queue: every verification request pending, the oldest first (feature 106). Only an administrator reads it (ADR 3, ADR 73). */
export class ListVerificationRequestsQueryHandler extends QueryHandler<
  IListingQueries,
  ListVerificationRequestsQuery,
  IResult<VerificationRequestView[]>
> {
  constructor(
    queries: IListingQueries,
    private readonly administrators: IAdministrators,
  ) {
    super(queries);
  }

  async execute(
    _: ListVerificationRequestsQuery,
    context: ExecutionContext,
  ): Promise<IResult<VerificationRequestView[]>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Listings', 'Only an administrator reads the verification requests'));
    }

    return Result.ok(await this.queries.findPendingVerificationRequests());
  }
}
