import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Payments/Application/Ports/IAdministrators';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IReconciliationQueries } from '@Contexts/Payments/Application/Ports/IReconciliationQueries';
import { ReconciliationView } from '@Contexts/Payments/Application/ReadModel/ReconciliationView';
import { compare, type Movement } from '@Contexts/Payments/Domain/Reconciliation/Reconciliation';
import { ReconciliationDay } from '@Contexts/Payments/Domain/Reconciliation/ReconciliationDay';
import { NotAnAdministrator } from '@Contexts/Payments/Domain/Reconciliation/ReconciliationExceptions';

/** The day to reconcile, as the request wrote it: YYYY-MM-DD. */
export interface ReconcileQuery {
  date: string;
}

/**
 * An administrator compares, for one day, what the provider says moved with what OpenStay recorded moving: each payment, fee,
 * refund and payout, by type and by booking. Anyone else, signed in or not, is refused, and the administrator is decided by Accounts
 * (docs/adr/0039-reconciliation-and-its-administrators.md). The provider's word is read, never changed.
 */
export class ReconcileQueryHandler extends QueryHandler<
  IReconciliationQueries,
  ReconcileQuery,
  IResult<ReconciliationView>
> {
  constructor(
    queries: IReconciliationQueries,
    private readonly administrators: IAdministrators,
    private readonly provider: IPaymentProvider,
  ) {
    super(queries);
  }

  async execute({ date }: ReconcileQuery, context: ExecutionContext): Promise<IResult<ReconciliationView>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) return Result.fail(new NotAnAdministrator());

    const day = ReconciliationDay.create(date);
    if (day.isFailure()) return Result.fail(day.error);

    const transactions = await this.provider.transactions({ date: day.data.value });
    if (transactions.isFailure()) return Result.fail(transactions.error);

    const theirs: Movement[] = transactions.data.map(({ type, reference, amount }) => ({ type, reference, amount }));
    const ours = await this.queries.movementsOn(day.data.value);
    const { matched, mismatches } = compare(theirs, ours);
    return Result.ok({ date: day.data.value, matched, mismatches });
  }
}
