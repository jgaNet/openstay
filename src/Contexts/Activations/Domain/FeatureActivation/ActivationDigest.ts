import { createHash } from 'node:crypto';

import { Beneficiary, keyOf } from './Beneficiary';
import { ActivationState } from './FeatureActivation';

/**
 * What binds an administrator's approval of a decision on a feature's activation (ADR 117): the feature, how it stands now, its end
 * and its beneficiaries. A decision taken between the approval and its run, or a date passed, is another digest, and the approval is
 * void (ADR 100).
 */
export interface ActivationBindingContent {
  feature: string;
  state: ActivationState;
  until: string | null;
  beneficiaries: Beneficiary[];
}

/** The digest of an activation: a SHA-256, in hex, of its binding content in a fixed order, its beneficiaries sorted. */
export function digestOfActivation(content: ActivationBindingContent): string {
  const text = [
    'feature-activation',
    content.feature,
    content.state,
    content.until ?? '',
    content.beneficiaries.map(keyOf).sort().join(','),
  ].join('\n');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
