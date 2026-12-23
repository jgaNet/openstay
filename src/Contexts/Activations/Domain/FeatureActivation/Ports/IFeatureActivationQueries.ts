import { Beneficiary } from '@Contexts/Activations/Domain/FeatureActivation/Beneficiary';
import { ActivationRecord } from '@Contexts/Activations/Domain/FeatureActivation/ReadModels';

/**
 * The read side of the activations, as they are kept: what the queries derive their read models from at the clock's now, and what
 * a reservable feature's context reads, through a port of its own, to know whether the feature is open to the owner of its subject.
 */
export interface IFeatureActivationQueries {
  /** Every activation kept, by the feature's name in alphabetical order. */
  all(): Promise<ActivationRecord[]>;
  /** The activation of `feature`, or undefined while it was never reserved nor opened. */
  byFeature(feature: string): Promise<ActivationRecord | undefined>;
  /**
   * Whether `feature` is open to `beneficiary` (the organisation, or the account, that owns the subject) at `at` (ADR 222): a feature
   * never reserved, opened, or whose reservation's date passed is open to everyone; a running reservation is open to the beneficiaries
   * it names, and to nobody else. Nothing in Activations asks it: a reservable feature's context adapts its own port over it.
   */
  isOpenTo(feature: string, beneficiary: Beneficiary, at: Date): Promise<boolean>;
}
