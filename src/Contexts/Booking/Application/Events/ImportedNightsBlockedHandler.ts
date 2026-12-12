import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { ImportedNightsBlockedEvent } from '@Contexts/Booking/Domain/Calendar/CalendarEvents';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { OutsideStay } from '@Contexts/Booking/Domain/OutsideStay/OutsideStay';
import { IOutsideStayRepository } from '@Contexts/Booking/Domain/OutsideStay/Ports/IOutsideStayRepository';

/**
 * The policy on ImportedNightsBlocked (the outside-stays storm): an outside calendar's events now block nights they did not, so each event
 * the listing's calendars hold as last read has its stay taken elsewhere. An event no stay follows yet is born one, followed by its
 * calendar's address and its UID; an event whose stay runs on other dates moves it. A reaction of its own, in a transaction of its own.
 */
export class ImportedNightsBlockedHandler extends EventHandler<ImportedNightsBlockedEvent> {
  constructor(
    private readonly calendars: IListingCalendarRepository,
    private readonly stays: IOutsideStayRepository,
  ) {
    super();
  }

  async execute(event: ImportedNightsBlockedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const calendar = await this.calendars.findByListing(event.payload.listingId);
    if (!calendar) return Result.ok();

    const standing = await this.stays.findImportedByListing(calendar.listingId);
    const changed: OutsideStay[] = [];
    for (const followed of calendar.outsideEvents()) {
      const known = standing.find(stay => stay.follows(followed.url, followed.uid));
      if (known) {
        if (known.followEvent(followed.start, followed.end)) changed.push(known);
        continue;
      }
      const born = OutsideStay.importedFrom({
        listingId: calendar.listingId,
        hostId: calendar.hostId,
        url: followed.url,
        uid: followed.uid,
        from: followed.start,
        to: followed.end,
      });
      standing.push(born);
      changed.push(born);
    }

    for (const stay of changed) {
      const saved = await this.stays.save(stay);
      if (saved.isFailure()) return saved;
      publishDomainEvents(stay, context);
    }
    return Result.ok();
  }
}
