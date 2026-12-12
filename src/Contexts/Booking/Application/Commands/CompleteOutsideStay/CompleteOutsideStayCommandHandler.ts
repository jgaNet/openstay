import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Booking/Application/ListingCallers';
import { OutsideStayDetails } from '@Contexts/Booking/Domain/OutsideStay/OutsideStayDetails';
import { IOutsideStayRepository } from '@Contexts/Booking/Domain/OutsideStay/Ports/IOutsideStayRepository';

import { CompleteOutsideStayCommandEvent } from './CompleteOutsideStayCommandEvent';

/**
 * Completes a stay taken elsewhere (the outside-stays storm), when the caller is its listing's host or a manager of its organisation: its
 * channel, its guest, its guests' number, its amount and currency, its notes, every one optional and refused by its rule's name when it is
 * not allowed. No night changes. A stay that is not there is not found.
 */
export class CompleteOutsideStayCommandHandler extends CommandHandler<CompleteOutsideStayCommandEvent> {
  constructor(
    private readonly stays: IOutsideStayRepository,
    private readonly listings: IListingTerms,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: CompleteOutsideStayCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const details = OutsideStayDetails.create(payload);
    if (details.isFailure()) return details;

    const stay = await this.stays.findById(payload.id);
    if (!stay) return Result.fail(new NotFoundException('Booking', 'Stay not found'));
    const listing = await this.listings.findById(stay.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Stay not found'));

    const completed = stay.completeWith(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      details.data,
    );
    if (completed.isFailure()) return completed;

    const saved = await this.stays.save(stay);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(stay, context);
    return Result.ok({ id: stay.id });
  }
}
