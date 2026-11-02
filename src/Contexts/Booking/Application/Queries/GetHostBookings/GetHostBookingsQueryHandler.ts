import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Booking/Application/Ports/IHosts';
import { NotAHost } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { BookingView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';

export type GetHostBookingsQuery = { from: unknown; to: unknown };

/**
 * The requested and confirmed bookings of every listing a host has whose stay shares a night with the range, from `from`
 * up to the night before `to`, ordered by check-in date, then listing id, then booking id. Only a host reads them: any
 * other account is refused. Declined, expired and cancelled bookings are not shown (ADR 24).
 */
export class GetHostBookingsQueryHandler extends QueryHandler<
  IBookingQueries,
  GetHostBookingsQuery,
  IResult<BookingView[]>
> {
  constructor(
    queries: IBookingQueries,
    private readonly hosts: IHosts,
  ) {
    super(queries);
  }

  async execute({ from, to }: GetHostBookingsQuery, context: ExecutionContext): Promise<IResult<BookingView[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const range = NightRange.create({ from, to });
    if (range.isFailure()) return Result.fail(range.error);

    if (!(await this.hosts.isHost(by.data.value))) return Result.fail(new NotAHost());

    const bookings = await this.queries.findByHostInRange(by.data.value, range.data.value.from, range.data.value.to);
    return Result.ok(bookings.filter(booking => booking.status === 'requested' || booking.status === 'confirmed'));
  }
}
