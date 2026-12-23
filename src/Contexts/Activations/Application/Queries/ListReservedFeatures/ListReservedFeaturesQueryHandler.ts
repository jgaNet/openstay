import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { IFeatureActivationQueries } from '@Contexts/Activations/Domain/FeatureActivation/Ports/IFeatureActivationQueries';
import { ReservedFeatureView, standingAt } from '@Contexts/Activations/Domain/FeatureActivation/ReadModels';
import { ReservableFeatures } from '@Contexts/Activations/Domain/FeatureActivation/ReservableFeature';

export type ListReservedFeaturesQuery = Record<string, never>;

/**
 * The features reserved at the clock's now, as anyone reads them, signed in or not (the feature-reservations storm): each with its
 * description and the instant it opens to everyone, the soonest first; never to whom it is reserved.
 */
export class ListReservedFeaturesQueryHandler extends QueryHandler<
  IFeatureActivationQueries,
  ListReservedFeaturesQuery,
  IResult<ReservedFeatureView[]>
> {
  constructor(
    queries: IFeatureActivationQueries,
    private readonly features: ReservableFeatures,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(_: ListReservedFeaturesQuery, __: ExecutionContext): Promise<IResult<ReservedFeatureView[]>> {
    const at = this.clock();
    const descriptions = new Map(this.features.map(each => [each.name, each.description]));
    const reserved: ReservedFeatureView[] = [];
    for (const record of await this.queries.all()) {
      const standing = standingAt(record, at);
      if (standing.state !== 'reserved') continue;
      reserved.push({
        feature: record.feature,
        description: descriptions.get(record.feature) ?? record.feature,
        until: standing.until!,
      });
    }
    return Result.ok(reserved.sort((a, b) => a.until.localeCompare(b.until) || a.feature.localeCompare(b.feature)));
  }
}
