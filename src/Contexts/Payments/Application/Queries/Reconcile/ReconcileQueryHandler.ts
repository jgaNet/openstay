import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Payments/Application/Ports/IAdministrators';
import { IPaymentProvider, ProviderTransaction } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { Movement, Reconciliation, reconcile } from '@Contexts/Payments/Domain/Reconciliation/Reconciliation';
import { ReconciledDay } from '@Contexts/Payments/Domain/Reconciliation/ReconciledDay';
import { NotAnAdministrator } from '@Contexts/Payments/Domain/Reconciliation/ReconciliationExceptions';
import { ILedgerMovements } from '@Contexts/Payments/Domain/Reconciliation/Ports/ILedgerMovements';

export type ReconcileQuery = { date: unknown };

/**
 * An administrator compares the provider's transactions of a day with Akoste's ledger of the same day, matched by type and
 * booking, and reads every pair that does not agree (ADR 41). Only an administrator reconciles. The provider's answer is read as it
 * is: a day the provider cannot answer for is its refusal, not a difference between the two sides.
 */
export class ReconcileQueryHandler extends QueryHandler<ILedgerMovements, ReconcileQuery, IResult<Reconciliation>> {
  constructor(
    queries: ILedgerMovements,
    private readonly administrators: IAdministrators,
    private readonly provider: IPaymentProvider,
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

  async execute({ date }: ReconcileQuery, _context: ExecutionContext): Promise<IResult<Reconciliation>> {
    const day = ReconciledDay.create(date);
    if (day.isFailure()) return Result.fail(day.error);

    const transactions = await this.provider.transactions({ date: day.data.date });
    if (transactions.isFailure()) return Result.fail(transactions.error);

    const akoste = await this.queries.findMovements(day.data.range);
    return Result.ok(reconcile(day.data.date, transactions.data.map(toMovement), akoste));
  }
}

function toMovement(transaction: ProviderTransaction): Movement {
  return {
    type: transaction.type,
    reference: transaction.reference,
    currency: transaction.currency,
    amount: transaction.amount,
  };
}
