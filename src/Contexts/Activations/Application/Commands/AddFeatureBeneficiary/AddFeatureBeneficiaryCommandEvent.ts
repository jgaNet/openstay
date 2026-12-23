import { CommandEvent } from '@Architecture/Domain';

/**
 * An administrator adds a beneficiary (`{ kind, id }`) to a feature's running reservation, which it joins the end of (the
 * feature-reservations storm). `approvalId` is the administrator's approval of this very decision (ADR 117).
 */
export class AddFeatureBeneficiaryCommandEvent extends CommandEvent<{
  feature: string;
  beneficiary: unknown;
  approvalId?: string;
}> {}
