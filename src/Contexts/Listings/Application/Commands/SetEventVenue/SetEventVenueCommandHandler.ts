import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { EventVenue } from '@Contexts/Listings/Domain/Listing/EventVenue';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { SetEventVenueCommandEvent } from './SetEventVenueCommandEvent';

/**
 * Makes a listing an event venue, or a home again, when the caller is on its host side and it is not archived (the event-venues storm).
 * The deposit is read in the listing's currency, so the venue is checked once the listing is read.
 */
export class SetEventVenueCommandHandler extends CommandHandler<SetEventVenueCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: SetEventVenueCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    let venue: EventVenue | null = null;
    if (payload.venue) {
      const created = EventVenue.declare(
        {
          attendees: payload.attendees,
          sleeps: payload.sleeps,
          eventTypes: payload.eventTypes,
          deposit: payload.deposit,
        },
        listing.currency.code,
      );
      if (created.isFailure()) return created;
      venue = created.data;
    }

    const set = listing.setEventVenue(await callerOf(listing.organisationId, by.data, this.collaborators), venue);
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
