import { CommandEvent } from '@Architecture/Domain';

export interface ShareVisitGuidePayload {
  tripId: string;
  visitId: string;
}

/** A member shares the guide of a visit they wrote (ADR 242). */
export class ShareVisitGuideCommandEvent extends CommandEvent<ShareVisitGuidePayload> {}
