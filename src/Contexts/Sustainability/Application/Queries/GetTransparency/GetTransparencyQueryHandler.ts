import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IMonthlyBookings } from '@Contexts/Sustainability/Application/Ports/IMonthlyBookings';
import { IProviderFees } from '@Contexts/Sustainability/Application/Ports/IProviderFees';
import { costPerBookingOf } from '@Contexts/Sustainability/Domain/Transparency/CostPerBooking';
import { Month } from '@Contexts/Sustainability/Domain/Transparency/Month';
import { TransparencyFigures } from '@Contexts/Sustainability/Domain/Transparency/ReadModels';
import { ITransparencyQueries } from '@Contexts/Sustainability/Domain/Transparency/Ports/ITransparencyQueries';

export type GetTransparencyQuery = { month: unknown };

/**
 * Anyone reads a month's transparency figures (feature 82): the bookings confirmed in it, the provider's fees of its payments, the donations
 * paid in it, the running costs entered for it and what each booking cost. A month is YYYY-MM in UTC; there is no default month.
 */
export class GetTransparencyQueryHandler extends QueryHandler<
  ITransparencyQueries,
  GetTransparencyQuery,
  IResult<TransparencyFigures>
> {
  constructor(
    queries: ITransparencyQueries,
    private readonly bookings: IMonthlyBookings,
    private readonly fees: IProviderFees,
  ) {
    super(queries);
  }

  async execute(query: GetTransparencyQuery, _context: ExecutionContext): Promise<IResult<TransparencyFigures>> {
    const month = Month.create(query.month);
    if (month.isFailure()) return Result.fail(month.error);

    const { key, from, to } = month.data;
    const bookings = await this.bookings.confirmedBetween(from, to);
    const providerFees = await this.fees.feesBetween(from, to);
    const otherProviderFees = await this.fees.otherFeesBetween(from, to);
    const donations = await this.queries.donationsPaidBetween(from, to);
    const runningCosts = await this.queries.runningCostsOf(key);

    return Result.ok({
      month: key,
      bookings,
      providerFees,
      otherProviderFees,
      donations,
      runningCosts,
      costPerBooking: costPerBookingOf(runningCosts, providerFees, bookings),
    });
  }
}
