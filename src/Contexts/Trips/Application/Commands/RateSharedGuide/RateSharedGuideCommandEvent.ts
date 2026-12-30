import { CommandEvent } from '@Architecture/Domain';

export interface RateSharedGuidePayload {
  tripId: string;
  visitId: string;
  stars: number;
}

/** A member rates the shared guide a visit of their trip follows, from 1 to 5 stars (ADR 242). */
export class RateSharedGuideCommandEvent extends CommandEvent<RateSharedGuidePayload> {}
