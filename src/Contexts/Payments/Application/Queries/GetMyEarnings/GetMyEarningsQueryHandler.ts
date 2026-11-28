import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Currency } from '@SharedKernel/Domain/Money';

import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { EarningsYear } from '@Contexts/Payments/Domain/Earnings/EarningsYear';
import { MonthlyEarnings } from '@Contexts/Payments/Domain/Earnings/EarningsReadModels';
import { IEarningsQueries } from '@Contexts/Payments/Domain/Earnings/Ports/IEarningsQueries';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

export type GetMyEarningsQuery = { year: unknown; currency?: unknown };

/**
 * A host reads their earnings by month for a year, in one currency: each month in which the ledger has a line in it, in order, with
 * what was charged for their bookings, the fees, the refunds and the payouts (ADR 50, ADR 88). The euro when no currency is asked; a
 * currency that is not one of the four is refused. Only a host has earnings, so any other caller is refused as a non-host is for
 * payouts (ADR 37).
 */
export class GetMyEarningsQueryHandler extends QueryHandler<
  IEarningsQueries,
  GetMyEarningsQuery,
  IResult<MonthlyEarnings[]>
> {
  constructor(
    queries: IEarningsQueries,
    private readonly hosts: IHosts,
  ) {
    super(queries);
  }

  async execute(query: GetMyEarningsQuery, context: ExecutionContext): Promise<IResult<MonthlyEarnings[]>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return Result.fail(hostId.error);

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const year = EarningsYear.create(query.year);
    if (year.isFailure()) return Result.fail(year.error);

    const asked = query.currency === undefined ? Result.ok(Currency.default()) : Currency.create(query.currency);
    if (asked.isFailure()) return Result.fail(asked.error);

    return Result.ok(await this.queries.findEarningsByMonth(hostId.data.value, year.data, asked.data.code));
  }
}
