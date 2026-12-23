import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { Role } from '@SharedKernel/Domain';

import { UnknownFeature } from '@Contexts/Activations/Domain/FeatureActivation/FeatureActivationExceptions';
import { IFeatureActivationQueries } from '@Contexts/Activations/Domain/FeatureActivation/Ports/IFeatureActivationQueries';
import { FeatureView, featureViewOf } from '@Contexts/Activations/Domain/FeatureActivation/ReadModels';
import { ReservableFeatures } from '@Contexts/Activations/Domain/FeatureActivation/ReservableFeature';
import { IAdministrators } from '@Contexts/Activations/Application/Ports/IAdministrators';

export interface GetFeatureQuery {
  feature: string;
}

/**
 * A reservable feature with its activation at the clock's now, its beneficiaries and the digest an approval of a decision on it binds
 * (the feature-reservations storm, ADR 117); read by an administrator only. A feature the code does not declare is UnknownFeature.
 */
export class GetFeatureQueryHandler extends QueryHandler<
  IFeatureActivationQueries,
  GetFeatureQuery,
  IResult<FeatureView>
> {
  constructor(
    queries: IFeatureActivationQueries,
    private readonly features: ReservableFeatures,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  protected async guard(_: GetFeatureQuery, context: ExecutionContext): Promise<IResult<unknown>> {
    const { subjectId, role } = context.auth;
    if (!subjectId) return Result.fail(new NotAllowedException('Activations', 'Authentication required'));
    if (role === Role.ADMIN || (await this.administrators.isAdministrator(subjectId))) return Result.ok();
    return Result.fail(new NotAllowedException('Activations', 'Only an administrator reads a reservable feature'));
  }

  async execute(query: GetFeatureQuery): Promise<IResult<FeatureView>> {
    const feature = this.features.find(each => each.name === query.feature);
    if (!feature) return Result.fail(new UnknownFeature(query.feature));
    return Result.ok(featureViewOf(feature, await this.queries.byFeature(feature.name), this.clock()));
  }
}
