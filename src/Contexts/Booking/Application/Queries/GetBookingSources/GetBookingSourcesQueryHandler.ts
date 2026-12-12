import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Booking/Application/Ports/IHosts';
import { NotAHost } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { MonthlyBookingSource } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { BookingSourcesYear } from '@Contexts/Booking/Domain/Booking/BookingSourcesYear';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';

export type GetBookingSourcesQuery = { year: unknown };

/**
 * A host reads where the bookings of their listings came from (the direct-channel storm), beside the dashboard they already read: for
 * a year, written YYYY as the earnings by month read it, per month and per source, the bookings and the nights of their confirmed
 * stays that check in in it. Their listings are found as GetHostBookings finds them, by the host each booking names; only a host
 * reads them, and any other account is refused as it is there.
 */
export class GetBookingSourcesQueryHandler extends QueryHandler<
  IBookingQueries,
  GetBookingSourcesQuery,
  IResult<MonthlyBookingSource[]>
> {
  constructor(
    queries: IBookingQueries,
    private readonly hosts: IHosts,
  ) {
    super(queries);
  }

  async execute({ year }: GetBookingSourcesQuery, context: ExecutionContext): Promise<IResult<MonthlyBookingSource[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const asked = BookingSourcesYear.create(year);
    if (asked.isFailure()) return Result.fail(asked.error);

    if (!(await this.hosts.isHost(by.data.value))) return Result.fail(new NotAHost());

    return Result.ok(await this.queries.findSourcesByMonth(by.data.value, asked.data));
  }
}
