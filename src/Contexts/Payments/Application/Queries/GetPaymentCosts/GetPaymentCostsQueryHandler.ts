import { Currency } from '@SharedKernel/Domain/Money';
import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Payments/Application/Ports/IAdministrators';
import { paymentCostsOf } from '@Contexts/Payments/Domain/PaymentCosts/PaymentCosts';
import { PaymentCostsMonth } from '@Contexts/Payments/Domain/PaymentCosts/PaymentCostsMonth';
import { PaymentCostsFigures } from '@Contexts/Payments/Domain/PaymentCosts/PaymentCostsReadModels';
import { IPaymentCostsQueries } from '@Contexts/Payments/Domain/PaymentCosts/Ports/IPaymentCostsQueries';
import { NotAnAdministrator } from '@Contexts/Payments/Domain/Reconciliation/ReconciliationExceptions';

export type GetPaymentCostsQuery = { month: unknown; currency?: unknown };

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

  /** Only an administrator asks this (hardening PR 17: an administrator's check is the guard's, before anything is read). */
  protected async guard(_: unknown, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) return Result.fail(new NotAnAdministrator());
    return Result.ok();
  }

  async execute(
    { month, currency }: GetPaymentCostsQuery,
    _context: ExecutionContext,
  ): Promise<IResult<PaymentCostsFigures>> {
    const period = PaymentCostsMonth.create(month);
    if (period.isFailure()) return Result.fail(period.error);

    // The payments of one currency are counted, the one asked, the euro when none is (ADR 86).
    const asked =
      currency === undefined || currency === null ? Result.ok(Currency.default()) : Currency.create(currency);
    if (asked.isFailure()) return Result.fail(asked.error);
    const code = (asked.data as Currency).code;

    const { key, from, to } = period.data;
    const lines = await this.queries.providerLinesBetween(from, to, code);
    const direct = await this.queries.directBetween(from, to, code);
    return Result.ok({ ...paymentCostsOf(key, lines, direct), currency: code });
  }
}
