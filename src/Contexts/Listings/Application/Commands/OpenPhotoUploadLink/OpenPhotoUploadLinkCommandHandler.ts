import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IPhotoUploadSecrets } from '@Contexts/Listings/Application/Ports/IPhotoUploadSecrets';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';
import { photoUploadPage } from '@Contexts/Listings/Application/ListingPages';

import { OpenPhotoUploadLinkCommandEvent } from './OpenPhotoUploadLinkCommandEvent';

/**
 * The host, or a manager of its organisation, opens an upload link for the listing (ADR 130): whoever holds it adds photos from
 * their device without signing in, for thirty minutes. A link already open is closed by it. The answer is the page the link opens
 * and when it expires: the assistant hands it to the host.
 */
export class OpenPhotoUploadLinkCommandHandler extends CommandHandler<OpenPhotoUploadLinkCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
    private readonly secrets: IPhotoUploadSecrets,
    private readonly clock: Clock,
    private readonly site: string,
  ) {
    super();
  }

  async execute({ payload }: OpenPhotoUploadLinkCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    const caller = await callerOf(listing.organisationId, by.data, this.collaborators);

    const opened = listing.openPhotoUploadLink(caller, this.secrets.generate(), this.clock());
    if (opened.isFailure()) return opened;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok({
      url: photoUploadPage(this.site, opened.data.secret),
      expiresAt: opened.data.expiresAt.toISOString(),
    });
  }
}
