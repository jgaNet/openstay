import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Payments/Application/Ports/IAdministrators';
import { ILedgerMovements } from '@Contexts/Payments/Application/Ports/ILedgerMovements';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { ReconciliationReadModel } from '@Contexts/Payments/Application/ReadModel/ReconciliationReadModel';
import { compareMovements } from '@Contexts/Payments/Domain/Reconciliation/Reconciliation';
import { ReconciliationDay } from '@Contexts/Payments/Domain/Reconciliation/ReconciliationDay';

/** The day to reconcile, as it arrived: YYYY-MM-DD. */
export interface ReconcileFields {
  date: string;
}

/**
 * A day's reconciliation (ADR 41): the provider's transactions of the day, compared with OpenStay's ledger of the same day, pair by pair.
 * Only an administrator reconciles, and anyone else is refused; a day that is not a real day is refused before the provider is asked.
 */
export class ReconcileQueryHandler extends QueryHandler<
  ILedgerMovements,
  ReconcileFields,
  IResult<ReconciliationReadModel>
> {
  constructor(
    movements: ILedgerMovements,
    private provider: IPaymentProvider,
    private administrators: IAdministrators,
  ) {
    super(movements);
  }

  async execute({ date }: ReconcileFields, context: ExecutionContext): Promise<IResult<ReconciliationReadModel>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;

    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Payments', 'Only administrators reconcile'));
    }

    const day = ReconciliationDay.create(date);
    if (day.isFailure()) return day;

    const transactions = await this.provider.transactionsOn({ day: day.data.details });
    if (transactions.isFailure()) return transactions;

    const openstay = await this.queries.movementsOn(day.data.details);
    const comparison = compareMovements(
      transactions.data.map(transaction => ({
        type: transaction.type,
        reference: transaction.reference,
        amount: transaction.amount,
      })),
      openstay.map(movement => ({ type: movement.type, reference: movement.reference, amount: movement.amount })),
    );

    return Result.ok({ date: day.data.details, matched: comparison.matched, mismatches: comparison.mismatches });
  }
}
