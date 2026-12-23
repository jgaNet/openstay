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

  /** Only an administrator asks this (hardening PR 17: an administrator's check is the guard's, before anything is read). */
  protected async guard(_: unknown, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Support');
    if (by.isFailure()) return Result.fail(by.error);
    if (!(await this.administrators.isAdministrator(by.data.value))) {
      return Result.fail(new NotAllowedException('Support', 'Only an administrator reads the claims to decide'));
    }
    return Result.ok();
  }

  async execute(_: GetClaimsToDecideQuery, _context: ExecutionContext): Promise<IResult<ClaimView[]>> {
    return Result.ok(await this.queries.listToDecide());
  }
}
