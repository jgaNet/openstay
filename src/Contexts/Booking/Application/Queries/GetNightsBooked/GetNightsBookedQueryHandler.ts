import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { ICityNightCaps } from '@Contexts/Booking/Application/Ports/ICityNightCaps';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { readsThroughOrganisation } from '@Contexts/Booking/Application/ListingCallers';
import { InvalidYear } from '@Contexts/Booking/Domain/Calendar/CalendarExceptions';
import { NightsBookedInYear } from '@Contexts/Booking/Domain/Calendar/CalendarReadModels';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

export type GetNightsBookedQuery = { listingId: string; year: unknown };

/**
 * The nights a listing's confirmed bookings take in a calendar year, by their dates as they stand, and the cap its city sets
 * on them (feature 93), `null` when there is none, and the nights booked elsewhere the cap counts beside them (the outside-stays storm). For the listing's host and for the members of its organisation, owners,
 * managers and viewers alike (request 24); to anyone else the listing does not exist.
 */
export class GetNightsBookedQueryHandler extends QueryHandler<
  IListingTerms,
  GetNightsBookedQuery,
  IResult<NightsBookedInYear>
> {
  constructor(
    listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly collaborators: ICollaborators,
    private readonly nightCaps: ICityNightCaps,
  ) {
    super(listings);
  }

  async execute(
    { listingId, year }: GetNightsBookedQuery,
    context: ExecutionContext,
  ): Promise<IResult<NightsBookedInYear>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    if (typeof year !== 'string' || !/^\d{4}$/.test(year)) return Result.fail(new InvalidYear(year));

    const listing = await this.queries.findById(listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const member = await readsThroughOrganisation(listing.organisationId, by.data.value, this.collaborators);
    if (listing.hostId !== by.data.value && !member) {
      return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    }

    const calendar = await this.calendars.findByListing(listingId);
    const cap = await this.nightCaps.findNightCap(listing.city);
    return Result.ok({
      year: Number(year),
      nights: calendar ? calendar.confirmedNightsIn(year) : 0,
      elsewhereNights: calendar ? calendar.elsewhereNightsIn(year) : 0,
      cap,
    });
  }
}
