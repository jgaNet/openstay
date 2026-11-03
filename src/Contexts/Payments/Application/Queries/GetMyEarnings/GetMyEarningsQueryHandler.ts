import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IEarningsQueries } from '@Contexts/Payments/Application/Ports/IEarningsQueries';
import { MonthEarningsReadModel } from '@Contexts/Payments/Application/ReadModel/EarningsReadModel';
import { EarningsYear, EarningsYearFields } from '@Contexts/Payments/Domain/Ledger/EarningsYear';

/**
 * The signed-in host's earnings by month of a year: what was charged, the fees, the refunds and the payouts of their bookings, in the
 * months the provider confirmed them (feature 48). A year that is not a real year is refused; a host sees only their own bookings.
 */
export class GetMyEarningsQueryHandler extends QueryHandler<
  IEarningsQueries,
  EarningsYearFields,
  IResult<MonthEarningsReadModel[]>
> {
  async execute(raw: EarningsYearFields, context: ExecutionContext): Promise<IResult<MonthEarningsReadModel[]>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;

    const year = EarningsYear.create(raw);
    if (year.isFailure()) return year;

    return Result.ok(await this.queries.earningsFor(caller.data.value, year.data));
  }
}
