import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { ImportedNightsReleasedEvent } from '@Contexts/Booking/Domain/Calendar/CalendarEvents';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { IOutsideStayRepository } from '@Contexts/Booking/Domain/OutsideStay/Ports/IOutsideStayRepository';

/**
 * The policy on ImportedNightsReleased (the outside-stays storm): nights no outside event blocks any more were freed, so each stay that
 * follows an event its calendar no longer holds ends, at the clock's time; one whose event still stands on other dates (it shrank) moves
 * with it. A reaction of its own, in a transaction of its own.
 */
export class ImportedNightsReleasedHandler extends EventHandler<ImportedNightsReleasedEvent> {
  constructor(
    private readonly calendars: IListingCalendarRepository,
    private readonly stays: IOutsideStayRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: ImportedNightsReleasedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const calendar = await this.calendars.findByListing(event.payload.listingId);
    const events = calendar ? calendar.outsideEvents() : [];
    const at = this.clock();

    for (const stay of await this.stays.findImportedByListing(event.payload.listingId)) {
      const still = events.find(each => stay.follows(each.url, each.uid));
      if (still && !stay.followEvent(still.start, still.end)) continue;
      if (!still) stay.endWithEvent(at);

      const saved = await this.stays.save(stay);
      if (saved.isFailure()) return saved;
      publishDomainEvents(stay, context);
    }
    return Result.ok();
  }
}
