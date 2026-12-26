import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';

import { IHosts } from '@Contexts/Booking/Application/Ports/IHosts';
import { HostBookingEntry } from '@Contexts/Booking/Application/Queries/GetHostBookings/GetHostBookingsQueryHandler';
import { NotAHost } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { BookingView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IOutsideStayQueries } from '@Contexts/Booking/Domain/OutsideStay/Ports/IOutsideStayQueries';

export type GetHostDayQuery = Record<string, never>;

/** A host's day (the host-today storm): who arrives, who leaves, who is staying, and the requests waiting for an answer. */
export interface HostDayView {
  /** OpenStay's day, from its one clock: `YYYY-MM-DD`. */
  day: string;
  /** The stays whose check-in is today, by listing, then id. */
  arrivals: HostBookingEntry[];
  /** The stays whose check-out is today, by listing, then id. */
  departures: HostBookingEntry[];
  /** The stays under way, neither arriving nor leaving today, by check-out, then listing, then id. */
  staying: HostBookingEntry[];
  /** The requests waiting for the host's answer, whatever their dates, the one that lapses first first. */
  requests: BookingView[];
}

const ascending = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byListing = (a: HostBookingEntry, b: HostBookingEntry) =>
  ascending(a.listingId, b.listingId) || ascending(a.id, b.id);

const shifted = (day: string, days: number) => {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return dayOf(at);
};

/**
 * The host's day, on OpenStay's one clock (the host-today storm): the bookings confirmed — paid or not — and the stays taken
 * elsewhere, each marked as such, that arrive today, leave today or are under way; and the requests that wait for the host's
 * answer, whatever their dates, until it is given or they lapse. A booking cancelled, declined or lapsed is not in it, nor a
 * stay taken elsewhere that was cancelled or left its calendar before its first night. Only a host reads it: any other account is
 * refused.
 */
export class GetHostDayQueryHandler extends QueryHandler<IBookingQueries, GetHostDayQuery, IResult<HostDayView>> {
  constructor(
    queries: IBookingQueries,
    private readonly hosts: IHosts,
    private readonly outsideStays: IOutsideStayQueries,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(_query: GetHostDayQuery, context: ExecutionContext): Promise<IResult<HostDayView>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);
    const hostId = by.data.value;
    if (!(await this.hosts.isHost(hostId))) return Result.fail(new NotAHost());

    const day = dayOf(this.clock());
    // Last night and tonight: a stay that leaves today held last night, one that arrives today holds tonight.
    const from = shifted(day, -1);
    const to = shifted(day, 1);
    const entries: HostBookingEntry[] = [
      ...(await this.queries.findByHostInRange(hostId, from, to))
        .filter(booking => booking.status === 'confirmed')
        .map(booking => ({ ...booking, elsewhere: false as const })),
      ...(await this.outsideStays.ofHostBetween(hostId, from, to))
        .filter(stay => stay.stayed)
        .map(stay => ({ ...stay, elsewhere: true as const })),
    ];
    const requests = (await this.queries.findRequestedByHost(hostId)).filter(booking => booking.status === 'requested');

    return Result.ok({
      day,
      arrivals: entries.filter(entry => entry.checkIn === day).sort(byListing),
      departures: entries.filter(entry => entry.checkOut === day).sort(byListing),
      staying: entries
        .filter(entry => entry.checkIn < day && entry.checkOut > day)
        .sort((a, b) => ascending(a.checkOut, b.checkOut) || byListing(a, b)),
      requests: requests.sort((a, b) => ascending(a.expiresAt ?? '', b.expiresAt ?? '') || ascending(a.id, b.id)),
    });
  }
}
