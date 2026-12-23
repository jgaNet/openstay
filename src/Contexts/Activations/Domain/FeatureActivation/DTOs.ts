import { Beneficiary } from './Beneficiary';

/**
 * What a feature's activation is as it is kept: `reserved` (to `beneficiaries` until `until`), or `open` to everyone for good since
 * `openedAt`. A reservation whose date passed is open at that date, before the sweep says so. `noticedFor` is the end date the
 * thirty days' notice was said for, null while it was not; `until` stays once the feature is open, as it was last.
 */
export type ActivationStatus = 'reserved' | 'open';

export interface FeatureActivationSnapshot {
  feature: string;
  version: number;
  status: ActivationStatus;
  beneficiaries: Beneficiary[];
  until: string | null;
  noticedFor: string | null;
  openedAt: string | null;
}

/** An administrator's decision, as the handler hands it to the activation: who decided, and when, at the one clock. */
export interface Decision {
  adminId: string;
  at: Date;
}
