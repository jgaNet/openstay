import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { sameBeneficiary } from '@Contexts/Activations/Domain/FeatureActivation/Beneficiary';
import { IFeatureActivationQueries } from '@Contexts/Activations/Domain/FeatureActivation/Ports/IFeatureActivationQueries';
import { MyReservedFeatureView, standingAt } from '@Contexts/Activations/Domain/FeatureActivation/ReadModels';
import { ReservableFeatures } from '@Contexts/Activations/Domain/FeatureActivation/ReservableFeature';
import { IBeneficiaries } from '@Contexts/Activations/Application/Ports/IBeneficiaries';

export type GetMyReservedFeaturesQuery = Record<string, never>;

/**
 * The reservations running at the clock's now that name the signed-in account, or an organisation it owns or manages, which Accounts
 * says (the feature-reservations storm): each with its description, the instant it opens to everyone, and which of the caller's own
 * it names — never the other beneficiaries. The soonest end first; `[]` when none.
 */
export class GetMyReservedFeaturesQueryHandler extends QueryHandler<
  IFeatureActivationQueries,
  GetMyReservedFeaturesQuery,
  IResult<MyReservedFeatureView[]>
> {
  constructor(
    queries: IFeatureActivationQueries,
    private readonly features: ReservableFeatures,
    private readonly beneficiaries: IBeneficiaries,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(_: GetMyReservedFeaturesQuery, context: ExecutionContext): Promise<IResult<MyReservedFeatureView[]>> {
    const caller = requireSignedIn(context, 'Activations');
    if (caller.isFailure()) return Result.fail(caller.error);

    const mine = await this.beneficiaries.of(caller.data.value);
    const at = this.clock();
    const descriptions = new Map(this.features.map(each => [each.name, each.description]));
    const reserved: MyReservedFeatureView[] = [];
    for (const record of await this.queries.all()) {
      const standing = standingAt(record, at);
      if (standing.state !== 'reserved') continue;
      const named = standing.beneficiaries.filter(each => mine.some(own => sameBeneficiary(each, own)));
      if (named.length === 0) continue;
      reserved.push({
        feature: record.feature,
        description: descriptions.get(record.feature) ?? record.feature,
        until: standing.until!,
        beneficiaries: named,
      });
    }
    return Result.ok(reserved.sort((a, b) => a.until.localeCompare(b.until) || a.feature.localeCompare(b.feature)));
  }
}
