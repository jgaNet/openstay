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
import { OutsideStay } from '@Contexts/Booking/Domain/OutsideStay/OutsideStay';
import { OutsideStayDetails } from '@Contexts/Booking/Domain/OutsideStay/OutsideStayDetails';
import { IOutsideStayRepository } from '@Contexts/Booking/Domain/OutsideStay/Ports/IOutsideStayRepository';

import { RecordOutsideStayCommandEvent } from './RecordOutsideStayCommandEvent';

/**
 * Records a stay taken elsewhere by hand (the outside-stays storm), when the caller is the listing's host or a manager of its organisation:
 * the stay is born with what the host says of it, and the listing's calendar takes its nights like a host's block, in the same transaction;
 * a night that is not free refuses it by name. Answers the stay's id.
 */
export class RecordOutsideStayCommandHandler extends CommandHandler<RecordOutsideStayCommandEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly stays: IOutsideStayRepository,
    private readonly collaborators: ICollaborators,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: RecordOutsideStayCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const range = NightRange.create({ from: payload.from, to: payload.to });
    if (range.isFailure()) return range;
    const details = OutsideStayDetails.create(payload);
    if (details.isFailure()) return details;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const stay = OutsideStay.recordedByHand({
      listingId: listing.id,
      hostId: new Id(listing.hostId),
      by: await callerOf(listing.organisationId, by.data, this.collaborators),
      range: range.data,
      details: details.data,
    });
    if (stay.isFailure()) return stay;

    const calendar =
      (await this.calendars.findByListing(listing.id)) ??
      ListingCalendar.create({ listingId: listing.id, hostId: new Id(listing.hostId) });
    const taken = calendar.takeElsewhere(stay.data.id, range.data.nights(), this.clock());
    if (taken.isFailure()) return taken;

    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;
    const saved = await this.stays.save(stay.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(calendar, context);
    this.publishDomainEvents(stay.data, context);
    return Result.ok({ id: stay.data.id });
  }
}
