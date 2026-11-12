import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Payments/Application/Ports/IAdministrators';
import { paymentCostsOf } from '@Contexts/Payments/Domain/PaymentCosts/PaymentCosts';
import { PaymentCostsMonth } from '@Contexts/Payments/Domain/PaymentCosts/PaymentCostsMonth';
import { PaymentCostsFigures } from '@Contexts/Payments/Domain/PaymentCosts/PaymentCostsReadModels';
import { IPaymentCostsQueries } from '@Contexts/Payments/Domain/PaymentCosts/Ports/IPaymentCostsQueries';
import { NotAnAdministrator } from '@Contexts/Payments/Domain/Reconciliation/ReconciliationExceptions';

export type GetPaymentCostsQuery = { month: unknown };

/**
 * An administrator reads a month's payment costs (feature 83): what the provider took on the payments that succeeded in the month and the
 * fees it gave, split by who bore them, and the bookings declared paid directly. A month is YYYY-MM in UTC, and there is no default month.
 * Only an administrator, named by ADMIN_EMAILS, reads them.
 */
export class GetPaymentCostsQueryHandler extends QueryHandler<
  IPaymentCostsQueries,
  GetPaymentCostsQuery,
  IResult<PaymentCostsFigures>
> {
  constructor(
    queries: IPaymentCostsQueries,
    private readonly administrators: IAdministrators,
  ) {
    super(queries);
  }

  async execute({ month }: GetPaymentCostsQuery, context: ExecutionContext): Promise<IResult<PaymentCostsFigures>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return Result.fail(caller.error);

    if (!(await this.administrators.isAdministrator(caller.data.value))) return Result.fail(new NotAnAdministrator());

    const period = PaymentCostsMonth.create(month);
    if (period.isFailure()) return Result.fail(period.error);

    const { key, from, to } = period.data;
    const lines = await this.queries.providerLinesBetween(from, to);
    const direct = await this.queries.directBetween(from, to);
    return Result.ok(paymentCostsOf(key, lines, direct));
  }
}
