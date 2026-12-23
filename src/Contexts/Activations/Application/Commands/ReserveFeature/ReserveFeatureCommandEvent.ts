import { CommandEvent } from '@Architecture/Domain';

/**
 * An administrator reserves a reservable feature to some organisations and accounts (`beneficiaries`, each `{ kind, id }`) until
 * `until`, an ISO 8601 date (the feature-reservations storm). `approvalId` is the administrator's approval of this very decision
 * (ADR 117), which a channel that requires one sends and the handler uses once.
 */
export class ReserveFeatureCommandEvent extends CommandEvent<{
  feature: string;
  beneficiaries: unknown[];
  until: string;
  approvalId?: string;
}> {}
