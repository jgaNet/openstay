import { CommandEvent } from '@Architecture/Domain';

/**
 * An administrator extends a feature's running reservation to `until`, an ISO 8601 date later than its end (the
 * feature-reservations storm). `approvalId` is the administrator's approval of this very decision (ADR 117).
 */
export class ExtendFeatureReservationCommandEvent extends CommandEvent<{
  feature: string;
  until: string;
  approvalId?: string;
}> {}
