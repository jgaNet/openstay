import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Booking/Application/Ports/IHosts';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { NotAHost } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { ListingOccupancy } from '@Contexts/Booking/Domain/Calendar/CalendarReadModels';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

export type GetHostOccupancyQuery = { from: unknown; to: unknown };

/**
 * The occupancy of every listing a host has, in whatever state it is, over the range of nights from `from` up to the
 * night before `to`, ordered by listing id. Per listing: the nights not blocked by its host (the nights it could be
 * booked), the nights confirmed bookings take among them, the nights stays taken elsewhere take among them and no booking here
 * (the outside-stays storm: an outside calendar's nights count as booked elsewhere, no longer as blocked), and the occupancy, a whole
 * percentage of the first, of both, rounded down, 0 when the first is 0. Only a host reads it: any other account is refused (ADR 24).
 */
export class GetHostOccupancyQueryHandler extends QueryHandler<
  IListingTerms,
  GetHostOccupancyQuery,
  IResult<ListingOccupancy[]>
> {
  constructor(
    listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly hosts: IHosts,
  ) {
    super(listings);
  }

  async execute({ from, to }: GetHostOccupancyQuery, context: ExecutionContext): Promise<IResult<ListingOccupancy[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const range = NightRange.create({ from, to });
    if (range.isFailure()) return Result.fail(range.error);

    if (!(await this.hosts.isHost(by.data.value))) return Result.fail(new NotAHost());

    const nights = range.data.nights();
    const listings = await this.queries.findByHost(by.data.value);
    const occupancy = await Promise.all(
      listings.map(async (listing): Promise<ListingOccupancy> => {
        const calendar = await this.calendars.findByListing(listing.id);
        const { available, booked, elsewhere } = calendar
          ? calendar.hostOccupancy(nights)
          : { available: nights.length, booked: 0, elsewhere: 0 };
        return {
          listingId: listing.id,
          availableNights: available,
          bookedNights: booked,
          elsewhereNights: elsewhere,
          occupancy: available === 0 ? 0 : Math.floor(((booked + elsewhere) * 100) / available),
        };
      }),
    );
    return Result.ok(occupancy);
  }
}
