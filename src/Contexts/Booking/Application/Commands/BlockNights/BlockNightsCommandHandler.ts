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

import { BlockNightsCommandEvent } from './BlockNightsCommandEvent';

/**
 * Blocks the nights of a range on a listing, when the caller is the listing's host. The calendar takes its host from
 * the listing's terms the first time a night is blocked; a range of nights already blocked changes nothing.
 */
export class BlockNightsCommandHandler extends CommandHandler<BlockNightsCommandEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly collaborators: ICollaborators,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: BlockNightsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const range = NightRange.create({ from: payload.from, to: payload.to });
    if (range.isFailure()) return range;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const calendar =
      (await this.calendars.findByListing(payload.listingId)) ??
      ListingCalendar.create({ listingId: payload.listingId, hostId: new Id(listing.hostId) });

    const blocked = calendar.block(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      range.data,
      this.clock(),
    );
    if (blocked.isFailure()) return blocked;

    const saved = await this.calendars.save(calendar);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(calendar, context);
    return Result.ok();
  }
}
