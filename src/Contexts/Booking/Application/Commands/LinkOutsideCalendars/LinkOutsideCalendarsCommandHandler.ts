import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Booking/Application/ListingCallers';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { OutsideCalendarUrls } from '@Contexts/Booking/Domain/Calendar/OutsideCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

import { LinkOutsideCalendarsCommandEvent } from './LinkOutsideCalendarsCommandEvent';

/**
 * Gives the outside calendars a listing follows, when the caller is its host or a manager of its organisation: the list
 * replaces the one it had, and an address removed frees at once the nights only its events blocked (feature 96). The
 * addresses are fetched by the sweep, not here.
 */
export class LinkOutsideCalendarsCommandHandler extends CommandHandler<LinkOutsideCalendarsCommandEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly collaborators: ICollaborators,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: LinkOutsideCalendarsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const urls = OutsideCalendarUrls.create(payload.urls);
    if (urls.isFailure()) return urls;

    const calendar =
      (await this.calendars.findByListing(payload.listingId)) ??
      ListingCalendar.create({ listingId: payload.listingId, hostId: new Id(listing.hostId) });

    const caller = await callerOf(listing.organisationId, by.data, this.collaborators);
    const linked = calendar.linkOutsideCalendars(caller, urls.data, this.clock());
    if (linked.isFailure()) return linked;

    const saved = await this.calendars.save(calendar);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(calendar, context);
    return Result.ok();
  }
}
