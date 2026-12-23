import { CommandEvent } from '@Architecture/Domain';

/**
 * An administrator opens a feature to everyone, for good, before its reservation's date (the feature-reservations storm).
 * `approvalId` is the administrator's approval of this very decision (ADR 117).
 */
export class OpenFeatureCommandEvent extends CommandEvent<{ feature: string; approvalId?: string }> {}
