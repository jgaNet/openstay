import { CommandEvent } from '@Architecture/Domain';

export interface LeaveSharedGuidePayload {
  tripId: string;
  visitId: string;
}

/** A member has a visit of their trip leave the shared guide it follows (ADR 242). */
export class LeaveSharedGuideCommandEvent extends CommandEvent<LeaveSharedGuidePayload> {}
