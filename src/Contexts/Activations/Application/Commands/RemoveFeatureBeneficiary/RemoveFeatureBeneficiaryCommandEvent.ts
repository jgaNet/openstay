import { CommandEvent } from '@Architecture/Domain';

/**
 * An administrator takes a beneficiary out of a feature's running reservation (the feature-reservations storm): `beneficiary` is
 * written `organisation:<id>` or `account:<id>`, as the path says it. `approvalId` is the administrator's approval of this very
 * decision (ADR 117).
 */
export class RemoveFeatureBeneficiaryCommandEvent extends CommandEvent<{
  feature: string;
  beneficiary: string;
  approvalId?: string;
}> {}
