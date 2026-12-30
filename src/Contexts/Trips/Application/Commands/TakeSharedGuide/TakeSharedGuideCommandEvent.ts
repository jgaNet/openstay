import { CommandEvent } from '@Architecture/Domain';

export interface TakeSharedGuidePayload {
  tripId: string;
  visitId: string;
  guideId: string;
}

/** A member takes, for a visit of their trip, a guide another trip shared of the same card (ADR 242). */
export class TakeSharedGuideCommandEvent extends CommandEvent<TakeSharedGuidePayload> {}
