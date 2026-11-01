import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { BlockNightsInListingsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNightsInListings/BlockNightsInListingsCommandEvent';
import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { NoListingNamed } from '@Contexts/Booking/Domain/Calendar/CalendarExceptions';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';

/**
 * A host blocks the same nights in several of their listings, all or nothing (ADR 26). One transaction over several
 * calendars, on purpose: every calendar is loaded, asked and saved in the handler's unit of work, each with its version
 * check, so the first refusal rolls every save back and a booking made at the same moment wins or loses cleanly.
 */
export class BlockNightsInListingsCommandHandler extends CommandHandler<BlockNightsInListingsCommandEvent> {
  constructor(
    private terms: IListingTerms,
    private calendars: IListingCalendars,
  ) {
    super();
  }

  async execute({ payload }: BlockNightsInListingsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;

    const ids = [...new Set(payload.listingIds)].sort();
    if (ids.length === 0) return Result.fail(new NoListingNamed());

    const range = NightRange.create({ from: payload.from, to: payload.to });
    if (range.isFailure()) return range;

    const changed: ListingCalendar[] = [];
    for (const id of ids) {
      const listing = await this.terms.findListing(id);
      if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

      const calendar = (await this.calendars.load(listing.id)) ?? ListingCalendar.create({ listingId: listing.id });
      const blocked = calendar.block({ actorId: caller.data.value, hostId: listing.hostId, range: range.data });
      if (blocked.isFailure()) return blocked;
      changed.push(calendar);
    }

    for (const calendar of changed) {
      const saved = await this.calendars.save(calendar);
      if (saved.isFailure()) return saved;
      this.publishDomainEvents(calendar, context);
    }

    return Result.ok();
  }
}
