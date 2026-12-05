import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { ListingDetailView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IListingPricing } from '@Contexts/Listings/Application/Ports/IListingPricing';
import { withPricing } from '@Contexts/Listings/Application/ListingPricingView';

/**
 * The signed-in account's own listings, in every state, and the listings of the organisations it is a member of, as a
 * manager or a viewer (ADR 27). Nobody else's are ever read here. Each carries the pricing terms Pricing answers (ADR 45), and its
 * point exactly, as its host reads it, `withinMetres` 0 (ADR 115).
 */
export class GetMyListingsQueryHandler extends QueryHandler<IListingQueries, void, IResult<ListingDetailView[]>> {
  constructor(
    queries: IListingQueries,
    private readonly collaborators: ICollaborators,
    private readonly pricing: IListingPricing,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<ListingDetailView[]>> {
    const hostId = requireSignedIn(context, 'Listings');
    if (hostId.isFailure()) return hostId;

    const organisationIds = await this.collaborators.organisationIdsWhereMember(hostId.data.value);
    const listings = await this.queries.findByHostOrOrganisations(hostId.data.value, organisationIds);
    const terms = await this.pricing.findTerms(listings.map(listing => listing.id));
    return Result.ok(listings.map(listing => withPricing(listing, terms)));
  }
}
