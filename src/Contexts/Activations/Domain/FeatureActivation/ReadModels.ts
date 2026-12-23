import { Beneficiary } from './Beneficiary';
import { digestOfActivation } from './ActivationDigest';
import { ActivationState } from './FeatureActivation';

/**
 * A reservable feature as an administrator reads it (the feature-reservations storm), at the clock's now: how it stands
 * (`unreserved` while never reserved, `reserved`, or `open` for good, a date passed included), the end of its reservation (`until`,
 * an ISO instant, null while never reserved), its beneficiaries (none once open), when it opened (`openedAt`, null while not), and
 * the digest an approval of a decision on it binds (ADR 117).
 */
export interface FeatureView {
  feature: string;
  description: string;
  state: ActivationState;
  until: string | null;
  beneficiaries: Beneficiary[];
  openedAt: string | null;
  digest: string;
}

/** A feature reserved now, as anyone reads it: its description and the instant it opens to everyone, never to whom it is reserved. */
export interface ReservedFeatureView {
  feature: string;
  description: string;
  until: string;
}

/** A reservation a signed-in account benefits from now: the feature, when it opens to everyone, and which of its own it names. */
export interface MyReservedFeatureView {
  feature: string;
  description: string;
  until: string;
  beneficiaries: Beneficiary[];
}

/** An activation as it is kept, read for a screen: what the read models are derived from at an instant. */
export interface ActivationRecord {
  feature: string;
  status: 'reserved' | 'open';
  beneficiaries: Beneficiary[];
  until: string | null;
  openedAt: string | null;
}

/**
 * How a kept activation stands at `at` (or a feature never reserved, `undefined`): a reservation whose date passed is open from its
 * date, before the sweep says so; it then names nobody.
 */
export function standingAt(
  record: ActivationRecord | undefined,
  at: Date,
): { state: ActivationState; until: string | null; beneficiaries: Beneficiary[]; openedAt: string | null } {
  if (!record) return { state: 'unreserved', until: null, beneficiaries: [], openedAt: null };
  if (record.status === 'open')
    return { state: 'open', until: record.until, beneficiaries: [], openedAt: record.openedAt };
  if (Date.parse(record.until!) <= at.getTime()) {
    return { state: 'open', until: record.until, beneficiaries: [], openedAt: record.until };
  }
  return { state: 'reserved', until: record.until, beneficiaries: record.beneficiaries, openedAt: null };
}

/** A reservable feature as an administrator reads it at `at`, from what is kept of its activation, with the digest it binds. */
export function featureViewOf(
  feature: { name: string; description: string },
  record: ActivationRecord | undefined,
  at: Date,
): FeatureView {
  const standing = standingAt(record, at);
  return {
    feature: feature.name,
    description: feature.description,
    ...standing,
    digest: digestOfActivation({
      feature: feature.name,
      state: standing.state,
      until: standing.until,
      beneficiaries: standing.beneficiaries,
    }),
  };
}
