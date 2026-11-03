import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';
import { IPromotionCodeQueries } from '@Contexts/Pricing/Application/Ports/IPromotionCodeQueries';
import { PromotionCodeReadModel } from '@Contexts/Pricing/Application/ReadModel/PromotionCodeReadModel';
import { NotTheHost } from '@Contexts/Pricing/Domain/ListingPrices/PricingExceptions';

/** A listing's promotion codes, with their uses left, for the host who may create them: anyone else is told the listing is not found or refused. */
export class GetPromotionCodesQueryHandler extends QueryHandler<
  IPromotionCodeQueries,
  string,
  IResult<PromotionCodeReadModel[]>
> {
  constructor(
    queries: IPromotionCodeQueries,
    private hosts: IListingHosts,
  ) {
    super(queries);
  }

  async execute(listingId: string, context: ExecutionContext): Promise<IResult<PromotionCodeReadModel[]>> {
    const caller = requireSignedIn(context, 'Pricing');
    if (caller.isFailure()) return caller;

    const role = await this.hosts.roleOn({ listingId, accountId: caller.data.value });
    if (role === null) return Result.fail(new NotFoundException('Pricing', 'Listing not found'));
    if (role === 'viewer') return Result.fail(new NotTheHost());

    return Result.ok(await this.queries.listOfListing(listingId));
  }
}
