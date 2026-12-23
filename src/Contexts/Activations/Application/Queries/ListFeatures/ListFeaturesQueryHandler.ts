import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { Role } from '@SharedKernel/Domain';

import { IFeatureActivationQueries } from '@Contexts/Activations/Domain/FeatureActivation/Ports/IFeatureActivationQueries';
import { FeatureView, featureViewOf } from '@Contexts/Activations/Domain/FeatureActivation/ReadModels';
import { ReservableFeatures } from '@Contexts/Activations/Domain/FeatureActivation/ReservableFeature';
import { IAdministrators } from '@Contexts/Activations/Application/Ports/IAdministrators';

export type ListFeaturesQuery = Record<string, never>;

/**
 * Every feature the code declares reservable, in the order it declares them, with its activation at the clock's now and its
 * beneficiaries (the feature-reservations storm); read by an administrator only, anyone else refused.
 */
export class ListFeaturesQueryHandler extends QueryHandler<
  IFeatureActivationQueries,
  ListFeaturesQuery,
  IResult<FeatureView[]>
> {
  constructor(
    queries: IFeatureActivationQueries,
    private readonly features: ReservableFeatures,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  protected async guard(_: ListFeaturesQuery, context: ExecutionContext): Promise<IResult<unknown>> {
    const { subjectId, role } = context.auth;
    if (!subjectId) return Result.fail(new NotAllowedException('Activations', 'Authentication required'));
    if (role === Role.ADMIN || (await this.administrators.isAdministrator(subjectId))) return Result.ok();
    return Result.fail(new NotAllowedException('Activations', 'Only an administrator reads the reservable features'));
  }

  async execute(_: ListFeaturesQuery): Promise<IResult<FeatureView[]>> {
    const records = new Map((await this.queries.all()).map(each => [each.feature, each]));
    const at = this.clock();
    return Result.ok(this.features.map(feature => featureViewOf(feature, records.get(feature.name), at)));
  }
}
