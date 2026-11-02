import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ICollaborators } from '@Contexts/Pricing/Application/Ports/ICollaborators';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';
import { IPromotionCodeQueries } from '@Contexts/Pricing/Application/Ports/IPromotionCodeQueries';
import { PromotionCodeView } from '@Contexts/Pricing/Application/ReadModel/PromotionCodeView';
import { ListingNotPriceable } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFeeExceptions';

/** The listing whose promotion codes are asked for. */
export interface GetPromotionCodesQuery {
  id: string;
}

/**
 * The host of a listing, or a manager of its organisation, lists its promotion codes, with the uses left, in the order they were
 * created. Anyone else is refused, and a listing that does not exist is not found.
 */
export class GetPromotionCodesQueryHandler extends QueryHandler<
  IPromotionCodeQueries,
  GetPromotionCodesQuery,
  IResult<PromotionCodeView[]>
> {
  constructor(
    codes: IPromotionCodeQueries,
    private readonly listings: IListingHosts,
    private readonly collaborators: ICollaborators,
  ) {
    super(codes);
  }

  async execute({ id }: GetPromotionCodesQuery, context: ExecutionContext): Promise<IResult<PromotionCodeView[]>> {
    const caller = requireSignedIn(context, 'Pricing');
    if (caller.isFailure()) return Result.fail(caller.error);

    const listing = await this.listings.hostOf(id);
    if (!listing) return Result.fail(new NotFoundException('Pricing', 'Listing not found', { id }));

    const allowed =
      listing.hostId === caller.data.value ||
      (listing.organisationId !== undefined &&
        (await this.collaborators.managesOrganisation(caller.data.value, listing.organisationId)));
    if (!allowed) return Result.fail(new ListingNotPriceable({ listingId: id }));

    return Result.ok(await this.queries.forListing(id));
  }
}
