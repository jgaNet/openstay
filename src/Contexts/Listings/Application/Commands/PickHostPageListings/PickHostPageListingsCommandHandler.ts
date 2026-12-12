import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { OwnedListing } from '@Contexts/Listings/Domain/HostPage/HostPage';
import { IHostPageRepository } from '@Contexts/Listings/Domain/HostPage/Ports/IHostPageRepository';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { PickHostPageListingsCommandEvent } from './PickHostPageListingsCommandEvent';

/**
 * Picks the listings a page shows, in the order given, when the caller may change the page (the direct-channel storm). Each listing
 * is read as the aggregate it is, so that whose it is now is the one the page decides on; a listing that is not the owner's, or not
 * there, is refused. Whether it is published is not asked: the read leaves out the ones that are not.
 */
export class PickHostPageListingsCommandHandler extends CommandHandler<PickHostPageListingsCommandEvent> {
  constructor(
    private readonly pages: IHostPageRepository,
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: PickHostPageListingsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const page = await this.pages.findById(payload.pageId);
    if (!page) return Result.fail(new NotFoundException('Listings', 'Page not found'));

    const found: OwnedListing[] = [];
    for (const id of new Set(payload.listingIds)) {
      const listing = await this.listings.findById(id);
      if (listing) {
        found.push({ id, hostId: listing.hostId.value, organisationId: listing.organisationId?.value ?? null });
      }
    }

    const picked = page.pick(
      await callerOf(page.organisationId, by.data, this.collaborators),
      payload.listingIds,
      found,
    );
    if (picked.isFailure()) return picked;

    const saved = await this.pages.save(page);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(page, context);
    return Result.ok();
  }
}
