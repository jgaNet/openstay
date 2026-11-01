import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { ICalendarQueries } from '@Contexts/Booking/Application/Ports/ICalendarQueries';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { permissionOver } from '@Contexts/Booking/Application/Permissions/permissionOver';
import { CalendarNight } from '@Contexts/Booking/Application/ReadModel/CalendarNight';
import { PUBLISHED_STATUS } from '@Contexts/Booking/Application/ReadModel/ListingTerms';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';

export interface CalendarQuery {
  listingId: string;
  from: string;
  to: string;
}

/**
 * The calendar of a listing for a range of nights, one answer per night in date order. Anyone who can see the listing
 * reads it: a published one for all, any other for its host, and not found for the rest (as Listings shows it).
 */
export class GetCalendarQueryHandler extends QueryHandler<ICalendarQueries, CalendarQuery, IResult<CalendarNight[]>> {
  constructor(
    private terms: IListingTerms,
    calendars: ICalendarQueries,
    private collaborators: ICollaborators,
  ) {
    super(calendars);
  }

  async execute({ listingId, from, to }: CalendarQuery, context: ExecutionContext): Promise<IResult<CalendarNight[]>> {
    const listing = await this.terms.findListing(listingId);
    const viewer = context.auth.subjectId;
    const member = (await permissionOver(listing, viewer, this.collaborators)) !== null;
    const seen = listing?.status === PUBLISHED_STATUS || (listing !== null && (viewer === listing.hostId || member));
    if (!listing || !seen) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const range = NightRange.create({ from, to });
    if (range.isFailure()) return range;

    const unavailable = new Set(await this.queries.unavailableBetween(listingId, from, to, new Date().toISOString()));
    return Result.ok(range.data.nights().map(date => ({ date, available: !unavailable.has(date) })));
  }
}
