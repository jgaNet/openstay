import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IEarningsQueries } from '@Contexts/Payments/Application/Ports/IEarningsQueries';
import { EarningsMonthView } from '@Contexts/Payments/Application/ReadModel/EarningsView';
import { EarningsYear } from '@Contexts/Payments/Domain/Earnings/EarningsYear';

/** The year asked for, written YYYY. */
export interface GetMyEarningsQuery {
  year: string;
}

/**
 * A signed-in account reads its earnings per month for the year: what was charged for the bookings of the listings it hosts, the
 * provider's fees, the refunds and the payouts, each by when the provider said it happened. Only months with something are answered,
 * in order. A paid-directly booking counts nothing (docs/adr/0049-earnings-by-month.md).
 */
export class GetMyEarningsQueryHandler extends QueryHandler<
  IEarningsQueries,
  GetMyEarningsQuery,
  IResult<EarningsMonthView[]>
> {
  async execute({ year }: GetMyEarningsQuery, context: ExecutionContext): Promise<IResult<EarningsMonthView[]>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return Result.fail(caller.error);

    const parsed = EarningsYear.from(year);
    if (parsed.isFailure()) return Result.fail(parsed.error);

    return Result.ok(await this.queries.monthsOf(caller.data.value, { from: parsed.data.from, to: parsed.data.to }));
  }
}
