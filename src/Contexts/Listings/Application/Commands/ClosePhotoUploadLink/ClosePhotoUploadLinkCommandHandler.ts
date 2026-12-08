import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { ClosePhotoUploadLinkCommandEvent } from './ClosePhotoUploadLinkCommandEvent';

/** The host, or a manager of its organisation, closes the listing's upload link (ADR 130): a send through it is refused from then on. */
export class ClosePhotoUploadLinkCommandHandler extends CommandHandler<ClosePhotoUploadLinkCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: ClosePhotoUploadLinkCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    const caller = await callerOf(listing.organisationId, by.data, this.collaborators);

    const closed = listing.closePhotoUploadLink(caller);
    if (closed.isFailure()) return closed;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok({ id: listing._id.value });
  }
}
