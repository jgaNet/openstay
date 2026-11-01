import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { UnblockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/UnblockNights/UnblockNightsCommandEvent';
import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { permissionOver } from '@Contexts/Booking/Application/Permissions/permissionOver';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';

/**
 * A host unblocks nights of one of their listings: the calendar decides, and only the host of the listing may. A
 * listing that does not exist is not found; the calendar of a listing is made at its first change.
 */
export class UnblockNightsCommandHandler extends CommandHandler<UnblockNightsCommandEvent> {
  constructor(
    private terms: IListingTerms,
    private calendars: IListingCalendars,
    private collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: UnblockNightsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;

    const listing = await this.terms.findListing(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const range = NightRange.create({ from: payload.from, to: payload.to });
    if (range.isFailure()) return range;

    const calendar = (await this.calendars.load(listing.id)) ?? ListingCalendar.create({ listingId: listing.id });
    const actsForHost = (await permissionOver(listing, caller.data.value, this.collaborators)) === 'manager';
    const changed = calendar.unblock({
      actorId: caller.data.value,
      hostId: listing.hostId,
      actsForHost,
      range: range.data,
    });
    if (changed.isFailure()) return changed;

    const saved = await this.calendars.save(calendar);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(calendar, context);

    return Result.ok();
  }
}
