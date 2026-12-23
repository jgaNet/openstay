import { digestOfActivation } from '@Contexts/Activations/Domain/FeatureActivation/ActivationDigest';
import { IFeatureActivationRepository } from '@Contexts/Activations/Domain/FeatureActivation/Ports/IFeatureActivationRepository';

/**
 * The digest of a feature's activation as it stands at `at` (ADR 117): what an administrator's approval of a decision on it was asked
 * for, and is used for, by the decision's handler, before the decision's transaction begins. A feature never reserved has its digest
 * too, so that its first reservation is approved like any decision.
 */
export async function activationDigestNow(
  activations: IFeatureActivationRepository,
  feature: string,
  at: Date,
): Promise<string> {
  const activation = await activations.findByFeature(feature);
  if (!activation) return digestOfActivation({ feature, state: 'unreserved', until: null, beneficiaries: [] });
  const state = activation.stateAt(at);
  const snapshot = activation.toSnapshot();
  return digestOfActivation({
    feature,
    state,
    until: snapshot.until,
    beneficiaries: state === 'reserved' ? snapshot.beneficiaries : [],
  });
}
