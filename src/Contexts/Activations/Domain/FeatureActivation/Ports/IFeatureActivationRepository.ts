import { IResult } from '@Architecture/Domain';

import { FeatureActivation } from '@Contexts/Activations/Domain/FeatureActivation/FeatureActivation';

/**
 * The activations in storage, one per feature, read as the aggregate and saved at the version it was read at (CONC-OPTIMISTIC): a
 * second writer is refused with a ConcurrencyConflict and decides again on the first writer's activation.
 */
export interface IFeatureActivationRepository {
  /** The activation of `feature`, or undefined while it was never reserved nor opened. */
  findByFeature(feature: string): Promise<FeatureActivation | undefined>;
  /** The reservations still kept as reserved whose end is at `by` or before: what the sweep may have to tell or to open. */
  findReservedEndingBy(by: Date): Promise<FeatureActivation[]>;
  save(activation: FeatureActivation): Promise<IResult<undefined>>;
}
