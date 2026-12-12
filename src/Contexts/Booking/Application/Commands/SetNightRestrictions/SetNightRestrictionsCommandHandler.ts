import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Booking/Application/ListingCallers';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

import { SetNightRestrictionsCommandEvent } from './SetNightRestrictionsCommandEvent';

/**
 * Sets the restrictions of the nights of a range on a listing, when the caller is its host or a manager of its organisation (the
 * hotel-distribution storm). The calendar takes its host from the listing's terms the first time; the same restrictions set again change
 * nothing.
 */
export class SetNightRestrictionsCommandHandler extends CommandHandler<SetNightRestrictionsCommandEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly collaborators: ICollaborators,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: SetNightRestrictionsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const range = NightRange.create({ from: payload.from, to: payload.to });
    if (range.isFailure()) return range;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const calendar =
      (await this.calendars.findByListing(payload.listingId)) ??
      ListingCalendar.create({ listingId: payload.listingId, hostId: new Id(listing.hostId) });

    const restricted = calendar.restrict(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      range.data.nights().map(date => ({
        date,
        ...(payload.minNightsFromArrival !== undefined ? { minNightsFromArrival: payload.minNightsFromArrival } : {}),
        ...(payload.closedToArrival !== undefined ? { closedToArrival: payload.closedToArrival } : {}),
        ...(payload.closedToDeparture !== undefined ? { closedToDeparture: payload.closedToDeparture } : {}),
      })),
      this.clock(),
    );
    if (restricted.isFailure()) return restricted;

    const saved = await this.calendars.save(calendar);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(calendar, context);
    return Result.ok();
  }
}
