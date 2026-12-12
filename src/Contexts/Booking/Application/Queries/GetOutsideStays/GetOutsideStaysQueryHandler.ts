import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { readsThroughOrganisation } from '@Contexts/Booking/Application/ListingCallers';
import { OutsideStayView } from '@Contexts/Booking/Domain/OutsideStay/OutsideStayReadModels';
import { IOutsideStayQueries } from '@Contexts/Booking/Domain/OutsideStay/Ports/IOutsideStayQueries';

export type GetOutsideStaysQuery = { listingId: string };

/**
 * The stays taken elsewhere at a listing, by arrival, whatever their status (the outside-stays storm), for its host and for the members of
 * its organisation who read its bookings, owners, managers and viewers alike. To anyone else the listing is not there: a traveller, the
 * search and an administrator never see them.
 */
export class GetOutsideStaysQueryHandler extends QueryHandler<
  IOutsideStayQueries,
  GetOutsideStaysQuery,
  IResult<OutsideStayView[]>
> {
  constructor(
    queries: IOutsideStayQueries,
    private readonly listings: IListingTerms,
    private readonly collaborators: ICollaborators,
  ) {
    super(queries);
  }

  async execute({ listingId }: GetOutsideStaysQuery, context: ExecutionContext): Promise<IResult<OutsideStayView[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const listing = await this.listings.findById(listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    const member = await readsThroughOrganisation(listing.organisationId, by.data.value, this.collaborators);
    if (listing.hostId !== by.data.value && !member) {
      return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    }
    return Result.ok(await this.queries.ofListing(listingId));
  }
}
