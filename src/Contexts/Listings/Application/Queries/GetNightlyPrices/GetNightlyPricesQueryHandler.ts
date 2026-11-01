import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { NightSpan } from '@Contexts/Listings/Domain/Listing/NightSpan';
import { IListingQueries } from '@Contexts/Listings/Application/Ports/IListingQueries';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { NightlyPriceView } from '@Contexts/Listings/Application/ReadModel/NightlyPriceView';
import { viewerOf } from '@Contexts/Listings/Application/viewerOf';

/**
 * Anyone who sees a listing reads the nightly price of each night of a range, in date order. The range is checked
 * first; for anyone who does not see the listing it does not exist, as for an id that was never used.
 */
export class GetNightlyPricesQueryHandler extends QueryHandler<
  IListingQueries,
  { id: string; from: string; to: string },
  IResult<NightlyPriceView[]>
> {
  constructor(
    queries: IListingQueries,
    private readonly collaborators: ICollaborators,
  ) {
    super(queries);
  }

  async execute(
    { id, from, to }: { id: string; from: string; to: string },
    context: ExecutionContext,
  ): Promise<IResult<NightlyPriceView[]>> {
    const span = NightSpan.from({ from, to });
    if (span.isFailure()) return Result.fail(span.error);

    const viewer = await viewerOf(this.collaborators, context.auth.subjectId || undefined);
    const prices = await this.queries.nightlyPrices(id, viewer, {
      from: span.data.from,
      to: span.data.to,
    });
    if (!prices) return Result.fail(new NotFoundException('Listings', 'Listing not found', { id }));
    return Result.ok(prices);
  }
}
