import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Booking/Application/ListingCallers';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { IOutsideStayRepository } from '@Contexts/Booking/Domain/OutsideStay/Ports/IOutsideStayRepository';

import { CancelOutsideStayCommandEvent } from './CancelOutsideStayCommandEvent';

/**
 * Cancels a stay taken elsewhere that the host recorded by hand (the outside-stays storm), when the caller is its listing's host or a
 * manager of its organisation: the stay is cancelled and the calendar frees its nights, in the same transaction. An imported stay is
 * refused by name: it ends when its event leaves its calendar.
 */
export class CancelOutsideStayCommandHandler extends CommandHandler<CancelOutsideStayCommandEvent> {
  constructor(
    private readonly stays: IOutsideStayRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly listings: IListingTerms,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: CancelOutsideStayCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const stay = await this.stays.findById(payload.id);
    if (!stay) return Result.fail(new NotFoundException('Booking', 'Stay not found'));
    const listing = await this.listings.findById(stay.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Stay not found'));

    const cancelled = stay.cancelRecorded(await callerOf(listing.organisationId, by.data, this.collaborators));
    if (cancelled.isFailure()) return cancelled;

    const calendar = await this.calendars.findByListing(stay.listingId);
    if (calendar && calendar.freeElsewhere(stay.id)) {
      const savedCalendar = await this.calendars.save(calendar);
      if (savedCalendar.isFailure()) return savedCalendar;
      this.publishDomainEvents(calendar, context);
    }
    const saved = await this.stays.save(stay);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(stay, context);
    return Result.ok({ id: stay.id });
  }
}
