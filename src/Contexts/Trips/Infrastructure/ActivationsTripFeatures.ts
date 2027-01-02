import { Clock } from '@SharedKernel/Application/Clock';

import { IFeatureActivationQueries } from '@Contexts/Activations/Domain/FeatureActivation/Ports/IFeatureActivationQueries';
import { ITripFeatures, TripFeature } from '@Contexts/Trips/Application/Ports/ITripFeatures';

/**
 * Answers whether a feature of Trips is open to an account from Activations' read model (ADR 223, ADR 245): the account is the
 * beneficiary, at the clock's now. A feature never reserved, or opened, is open to everyone.
 */
export class ActivationsTripFeatures implements ITripFeatures {
  constructor(
    private readonly activations: IFeatureActivationQueries,
    private readonly clock: Clock,
  ) {}

  isOpenTo(feature: TripFeature, accountId: string): Promise<boolean> {
    return this.activations.isOpenTo(feature, { kind: 'account', id: accountId }, this.clock());
  }
}
