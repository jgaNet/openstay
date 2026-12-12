import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Booking/Application/Ports/IHosts';
import { NotAHost } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { BookingView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { OutsideStayView } from '@Contexts/Booking/Domain/OutsideStay/OutsideStayReadModels';
import { IOutsideStayQueries } from '@Contexts/Booking/Domain/OutsideStay/Ports/IOutsideStayQueries';

export type GetHostBookingsQuery = { from: unknown; to: unknown };

/** An entry of a host's dashboard: a booking made here, or a stay taken elsewhere, each marked as such (the outside-stays storm). */
export type HostBookingEntry = (BookingView & { elsewhere: false }) | (OutsideStayView & { elsewhere: true });

const ascending = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The requested and confirmed bookings of every listing a host has whose stay shares a night with the range, from `from`
 * up to the night before `to`, and the stays taken elsewhere that were stayed or stand over it, each marked as such (the outside-stays
 * storm), ordered by check-in date, then listing id, then id. Only a host reads them: any other account is refused. Declined, expired and
 * cancelled bookings are not shown (ADR 24), nor a stay taken elsewhere that was cancelled or left its calendar before its first night.
 */
export class GetHostBookingsQueryHandler extends QueryHandler<
  IBookingQueries,
  GetHostBookingsQuery,
  IResult<HostBookingEntry[]>
> {
  constructor(
    queries: IBookingQueries,
    private readonly hosts: IHosts,
    private readonly outsideStays: IOutsideStayQueries,
  ) {
    super(queries);
  }

  async execute({ from, to }: GetHostBookingsQuery, context: ExecutionContext): Promise<IResult<HostBookingEntry[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const range = NightRange.create({ from, to });
    if (range.isFailure()) return Result.fail(range.error);

    if (!(await this.hosts.isHost(by.data.value))) return Result.fail(new NotAHost());

    const { from: first, to: end } = range.data.value;
    const bookings = await this.queries.findByHostInRange(by.data.value, first, end);
    const elsewhere = await this.outsideStays.ofHostBetween(by.data.value, first, end);
    const entries: HostBookingEntry[] = [
      ...bookings
        .filter(booking => booking.status === 'requested' || booking.status === 'confirmed')
        .map(booking => ({ ...booking, elsewhere: false as const })),
      ...elsewhere.filter(stay => stay.stayed).map(stay => ({ ...stay, elsewhere: true as const })),
    ];
    return Result.ok(
      entries.sort(
        (a, b) => ascending(a.checkIn, b.checkIn) || ascending(a.listingId, b.listingId) || ascending(a.id, b.id),
      ),
    );
  }
}
