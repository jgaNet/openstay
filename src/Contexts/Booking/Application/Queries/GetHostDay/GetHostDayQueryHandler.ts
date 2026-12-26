import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';

import { IHosts } from '@Contexts/Booking/Application/Ports/IHosts';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { HostBookingEntry } from '@Contexts/Booking/Application/Queries/GetHostBookings/GetHostBookingsQueryHandler';
import { NotAHost } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { BookingView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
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
  /** The coming nights, from tonight on, and what each of them is at each listing the host has. */
  coming: HostComingNights;
}

/**
 * A night of a listing, as the host's coming days show it: `booked`, a confirmed booking that is paid; `waiting`, a request or a
 * confirmed booking not paid yet; `elsewhere`, a stay taken elsewhere; `blocked`, a night nobody may book (the host blocked it, an
 * outside calendar or the channel manager closed it, a traveller holds it); `free`, a night that may be booked.
 */
export type ComingNight = 'booked' | 'waiting' | 'elsewhere' | 'blocked' | 'free';

export interface HostComingNights {
  /** The nights, `YYYY-MM-DD`, tonight first. */
  nights: string[];
  /** Every listing the host has but the archived ones, by id, with what each night is there, in the order of `nights`. */
  listings: { listingId: string; title: string; nights: ComingNight[] }[];
}

/** How many nights the host's coming days show, tonight included. */
export const COMING_NIGHTS = 14;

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
    private readonly listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(_query: GetHostDayQuery, context: ExecutionContext): Promise<IResult<HostDayView>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);
    const hostId = by.data.value;
    if (!(await this.hosts.isHost(hostId))) return Result.fail(new NotAHost());

    const now = this.clock();
    const day = dayOf(now);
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
      coming: await this.coming(hostId, day, now),
      day,
      arrivals: entries.filter(entry => entry.checkIn === day).sort(byListing),
      departures: entries.filter(entry => entry.checkOut === day).sort(byListing),
      staying: entries
        .filter(entry => entry.checkIn < day && entry.checkOut > day)
        .sort((a, b) => ascending(a.checkOut, b.checkOut) || byListing(a, b)),
      requests: requests.sort((a, b) => ascending(a.expiresAt ?? '', b.expiresAt ?? '') || ascending(a.id, b.id)),
    });
  }

  /** What each of the coming nights is at each listing the host has: a booking here first, then a stay elsewhere, then the calendar. */
  private async coming(hostId: string, day: string, now: Date): Promise<HostComingNights> {
    const nights = Array.from({ length: COMING_NIGHTS }, (_, n) => shifted(day, n));
    const end = shifted(day, COMING_NIGHTS);
    const bookings = (await this.queries.findByHostInRange(hostId, day, end)).filter(
      booking => booking.status === 'confirmed' || booking.status === 'requested',
    );
    const stays = (await this.outsideStays.ofHostBetween(hostId, day, end)).filter(stay => stay.stayed);
    const listings = (await this.listings.findByHost(hostId)).filter(listing => listing.status !== 'archived');
    const covers = (stay: { checkIn: string; checkOut: string }, night: string) =>
      stay.checkIn <= night && night < stay.checkOut;
    return {
      nights,
      listings: await Promise.all(
        listings.map(async listing => {
          const calendar = await this.calendars.findByListing(listing.id);
          const open = calendar ? calendar.availability(nights, now) : null;
          return {
            listingId: listing.id,
            title: listing.title,
            nights: nights.map((night, n): ComingNight => {
              const booking = bookings.find(b => b.listingId === listing.id && covers(b, night));
              if (booking) return booking.status === 'confirmed' && booking.paidAt ? 'booked' : 'waiting';
              if (stays.some(stay => stay.listingId === listing.id && covers(stay, night))) return 'elsewhere';
              return open && !open[n].available ? 'blocked' : 'free';
            }),
          };
        }),
      ),
    };
  }
}
