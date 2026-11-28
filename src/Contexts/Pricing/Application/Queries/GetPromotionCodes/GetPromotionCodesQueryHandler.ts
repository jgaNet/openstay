import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { PromotionCodeView } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeReadModels';
import { IPromotionCodeQueries } from '@Contexts/Pricing/Domain/PromotionCode/Ports/IPromotionCodeQueries';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';

export type GetPromotionCodesQuery = { listingId: string };

/**
 * The promotion codes of a listing, in the order they were created, with the uses each has left. Only the listing's host, or a
 * manager of its organisation, reads them; to anyone else the listing does not exist, as it does not for the nightly prices.
 */
export class GetPromotionCodesQueryHandler extends QueryHandler<
  IPromotionCodeQueries,
  GetPromotionCodesQuery,
  IResult<PromotionCodeView[]>
> {
  constructor(
    queries: IPromotionCodeQueries,
    private readonly listings: IListingHosts,
  ) {
    super(queries);
  }

  async execute(
    { listingId }: GetPromotionCodesQuery,
    context: ExecutionContext,
  ): Promise<IResult<PromotionCodeView[]>> {
    const by = requireSignedIn(context, 'Pricing');
    if (by.isFailure()) return Result.fail(by.error);
    const caller = by.data.value;

    const facts = await this.listings.findListing(listingId, caller);
    if (!facts || (facts.hostId !== caller && !facts.managesOrganisation)) {
      return Result.fail(new NotFoundException('Pricing', 'Listing not found'));
    }
    return Result.ok(await this.queries.findByListing(listingId));
  }
}
