import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Support/Application/Ports/IAdministrators';
import { IClaimQueries } from '@Contexts/Support/Domain/Claim/Ports/IClaimQueries';
import { ClaimView } from '@Contexts/Support/Domain/Claim/ReadModels';

export type GetClaimsToDecideQuery = Record<string, never>;

/** The claims waiting for an administrator, open or answered, the oldest first. Only an administrator reads them. */
export class GetClaimsToDecideQueryHandler extends QueryHandler<
  IClaimQueries,
  GetClaimsToDecideQuery,
  IResult<ClaimView[]>
> {
  constructor(
    queries: IClaimQueries,
    private readonly administrators: IAdministrators,
  ) {
    super(queries);
  }

  async execute(_: GetClaimsToDecideQuery, context: ExecutionContext): Promise<IResult<ClaimView[]>> {
    const by = requireSignedIn(context, 'Support');
    if (by.isFailure()) return Result.fail(by.error);
    if (!(await this.administrators.isAdministrator(by.data.value))) {
      return Result.fail(new NotAllowedException('Support', 'Only an administrator reads the claims to decide'));
    }
    return Result.ok(await this.queries.listToDecide());
  }
}
