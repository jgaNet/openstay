import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { permissionOver } from '@Contexts/Listings/Application/Permissions/permissionOver';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { ExtraGuestsView, IExtraGuests } from '@Contexts/Listings/Application/Ports/IExtraGuests';
import { ILastMinute, LastMinuteView } from '@Contexts/Listings/Application/Ports/ILastMinute';
import { IListingQueries } from '@Contexts/Listings/Application/Ports/IListingQueries';
import { ListingReadModel } from '@Contexts/Listings/Application/ReadModel/ListingReadModel';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/**
 * A listing as it is shown: its read model, the fee per extra guest and the last-minute discount Pricing decides, each null until its
 * host sets it.
 */
export type ListingView = ListingReadModel & {
  extraGuests: ExtraGuestsView | null;
  lastMinute: LastMinuteView | null;
};

/**
 * One listing, for anyone who may see it: a published one for all, any other for its host and for a member of its organisation,
 * and not found for the rest (ADR 28).
 */
export class GetListingQueryHandler extends QueryHandler<IListingQueries, string, IResult<ListingView>> {
  constructor(
    queries: IListingQueries,
    private collaborators: ICollaborators,
    private extraGuests: IExtraGuests,
    private lastMinute: ILastMinute,
  ) {
    super(queries);
  }

  async execute(listingId: string, context: ExecutionContext): Promise<IResult<ListingView>> {
    const listing = await this.queries.findById(listingId);
    const permission = listing ? await permissionOver(listing, context.auth.subjectId, this.collaborators) : null;
    if (!listing || !isSeenBy(listing, context.auth.subjectId, permission !== null)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    return Result.ok({
      ...listing,
      extraGuests: await this.extraGuests.of(listing.id),
      lastMinute: await this.lastMinute.of(listing.id),
    });
  }
}
