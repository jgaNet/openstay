import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Payments/Application/Ports/IAdministrators';
import { PayoutStatusView } from '@Contexts/Payments/Domain/PayoutPause/PayoutPauseReadModels';
import { IPayoutPauseQueries } from '@Contexts/Payments/Domain/PayoutPause/Ports/IPayoutPauseQueries';
import { NotAnAdministrator } from '@Contexts/Payments/Domain/Reconciliation/ReconciliationExceptions';

/** Whether payouts are paused, since when and why (feature 100). Only an administrator reads it; reading it changes nothing. */
export class GetPayoutStatusQueryHandler extends QueryHandler<IPayoutPauseQueries, void, IResult<PayoutStatusView>> {
  constructor(
    queries: IPayoutPauseQueries,
    private readonly administrators: IAdministrators,
  ) {
    super(queries);
  }

  /** Only an administrator asks this (hardening PR 17: an administrator's check is the guard's, before anything is read). */
  protected async guard(_: unknown, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) return Result.fail(new NotAnAdministrator());
    return Result.ok();
  }

  async execute(_: void, _context: ExecutionContext): Promise<IResult<PayoutStatusView>> {
    return Result.ok(await this.queries.status());
  }
}
