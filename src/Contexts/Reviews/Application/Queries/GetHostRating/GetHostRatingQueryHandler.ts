import { QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';

import { IAccounts } from '@Contexts/Reviews/Application/Ports/IAccounts';
import { IListingHosts } from '@Contexts/Reviews/Application/Ports/IListingHosts';
import { IStayReviewQueries } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewQueries';
import { HostRatingView } from '@Contexts/Reviews/Domain/StayReview/StayReviewReadModels';
import { publishedTravellerReviews, ratingOf } from '@Contexts/Reviews/Domain/StayReview/Rating';

export type GetHostRatingQuery = { hostId: string };

/**
 * Anyone reads a host's rating: over every listing the host hosts, in every state, the published traveller's reviews of all of
 * them together, computed as a listing's is (ADR 61). A host with none has `overall: null` and `count: 0`. An id no account has is a
 * not-found. Only the traveller's reviews count: a host's review of a guest rates the guest, not the host.
 */
export class GetHostRatingQueryHandler extends QueryHandler<
  IStayReviewQueries,
  GetHostRatingQuery,
  IResult<HostRatingView>
> {
  constructor(
    queries: IStayReviewQueries,
    private readonly listings: IListingHosts,
    private readonly accounts: IAccounts,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute({ hostId }: GetHostRatingQuery) {
    if (!(await this.accounts.exists(hostId))) {
      return Result.fail(new NotFoundException('Reviews', 'Host not found'));
    }
    const today = dayOf(this.clock());
    const stays = await this.queries.findByListings(await this.listings.listingIdsOf(hostId));
    const rating = ratingOf(publishedTravellerReviews(stays, today));
    return Result.ok({ overall: rating?.overall ?? null, count: rating?.count ?? 0 });
  }
}
