import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Payments/Application/Ports/IAdministrators';
import { ProviderRequestInFlightView } from '@Contexts/Payments/Domain/ProviderRequest/ProviderRequestReadModels';
import { IProviderRequestQueries } from '@Contexts/Payments/Domain/ProviderRequest/Ports/IProviderRequestQueries';
import { NotAnAdministrator } from '@Contexts/Payments/Domain/Reconciliation/ReconciliationExceptions';

/** The most requests one answer lists: the oldest first, those an administrator reconciles first. */
export const IN_FLIGHT_LIMIT = 200;

/**
 * The requests to the provider with no certain answer (ADR 206), the oldest first: those still asked under their key, and those held
 * past 23 hours for an administrator to reconcile at the provider and release. Only an administrator reads them.
 */
export class GetProviderRequestsInFlightQueryHandler extends QueryHandler<
  IProviderRequestQueries,
  void,
  IResult<{ requests: ProviderRequestInFlightView[] }>
> {
  constructor(
    queries: IProviderRequestQueries,
    private readonly administrators: IAdministrators,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<{ requests: ProviderRequestInFlightView[] }>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) return Result.fail(new NotAnAdministrator());

    return Result.ok({ requests: await this.queries.inFlight(IN_FLIGHT_LIMIT) });
  }
}
