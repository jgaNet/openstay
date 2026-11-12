import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { ListingTranslationView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { canBeSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';

/**
 * Every language a listing has text in, the default included, in alphabetical order of tags. Anyone who can see the listing reads
 * them, by the rule GetListing applies: a listing that is not published is seen by its host and the members of its organisation,
 * and to anyone else it does not exist.
 */
export class GetListingTranslationsQueryHandler extends QueryHandler<
  IListingQueries,
  { listingId: string },
  IResult<ListingTranslationView[]>
> {
  constructor(
    queries: IListingQueries,
    private readonly collaborators: ICollaborators,
  ) {
    super(queries);
  }

  async execute(
    { listingId }: { listingId: string },
    context: ExecutionContext,
  ): Promise<IResult<ListingTranslationView[]>> {
    const listing = await this.queries.findView(listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const callerId = context.auth.subjectId;
    const memberOfItsOrganisation =
      listing.status !== ListingStatus.PUBLISHED &&
      callerId !== undefined &&
      listing.organisationId !== null &&
      (await this.collaborators.permissionIn(callerId, listing.organisationId)) !== null;

    if (!canBeSeenBy(listing, callerId, memberOfItsOrganisation)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }
    return Result.ok(await this.queries.findTranslations(listing.id));
  }
}
