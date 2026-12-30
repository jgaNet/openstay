import { CommandEvent } from '@Architecture/Domain';

export interface UnshareVisitGuidePayload {
  tripId: string;
  visitId: string;
}

/** A member stops sharing the guide of a visit they wrote (ADR 242). */
export class UnshareVisitGuideCommandEvent extends CommandEvent<UnshareVisitGuidePayload> {}
