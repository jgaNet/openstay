import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ICalendarLinkSecrets } from '@Contexts/Booking/Application/Ports/ICalendarLinkSecrets';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Booking/Application/ListingCallers';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

import { RotateCalendarLinkCommandEvent } from './RotateCalendarLinkCommandEvent';

/**
 * Replaces the secret address of a listing's calendar, when the caller is the listing's host or a manager of its
 * organisation (feature 95). Anyone else is told the listing is not there. The new address is the answer; the old one
 * reads nothing from the moment this is saved.
 */
export class RotateCalendarLinkCommandHandler extends CommandHandler<RotateCalendarLinkCommandEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly collaborators: ICollaborators,
    private readonly secrets: ICalendarLinkSecrets,
  ) {
    super();
  }

  async execute({ payload }: RotateCalendarLinkCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const caller = await callerOf(listing.organisationId, by.data, this.collaborators);
    if (!caller.managesOrganisation && caller.id.value !== listing.hostId) {
      return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    }

    const calendar =
      (await this.calendars.findByListing(payload.listingId)) ??
      ListingCalendar.create({ listingId: payload.listingId, hostId: new Id(listing.hostId) });

    const rotated = calendar.rotateLink(caller, this.secrets.generate());
    if (rotated.isFailure()) return rotated;

    const saved = await this.calendars.save(calendar);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(calendar, context);
    return Result.ok({ secret: rotated.data });
  }
}
