import { DomainEvent } from '@Architecture/Domain';

import { Beneficiary } from './Beneficiary';

/**
 * An administrator reserved a feature to `beneficiaries` until `until` (the feature-reservations storm). `until` and `at`, when it
 * was decided, are ISO 8601 instants. The audit log's entry is the policy's.
 */
export class FeatureReservedEvent extends DomainEvent<{
  feature: string;
  beneficiaries: Beneficiary[];
  until: string;
  adminId: string;
  at: string;
}> {}

/** An administrator added a beneficiary to a feature's reservation, which it shares the end of. */
export class FeatureBeneficiaryAddedEvent extends DomainEvent<{
  feature: string;
  beneficiary: Beneficiary;
  adminId: string;
  at: string;
}> {}

/** An administrator took a beneficiary out of a feature's reservation; the last one taken out leaves it open to nobody until its date. */
export class FeatureBeneficiaryRemovedEvent extends DomainEvent<{
  feature: string;
  beneficiary: Beneficiary;
  adminId: string;
  at: string;
}> {}

/** An administrator extended a feature's reservation from `from` to `until`, ISO 8601 instants. */
export class FeatureReservationExtendedEvent extends DomainEvent<{
  feature: string;
  from: string;
  until: string;
  adminId: string;
  at: string;
}> {}

/**
 * A feature opened to everyone, for good: an administrator opened it (`adminId`), or its reservation's date passed and the leader's
 * sweep said so (`adminId` null, `at` the date). The audit log keeps the administrator's decisions only.
 */
export class FeatureOpenedEvent extends DomainEvent<{
  feature: string;
  adminId: string | null;
  at: string;
}> {}

/**
 * A feature's reservation ends within thirty days, on `until`, as the leader's sweep found it at `at`: said once per reservation and
 * end date, again for a date extended after it was said. `beneficiaries` are the ones the reservation names then.
 */
export class FeatureReservationEndingEvent extends DomainEvent<{
  feature: string;
  beneficiaries: Beneficiary[];
  until: string;
  at: string;
}> {}
