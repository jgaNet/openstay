import { CommandEvent } from '@Architecture/Domain';

export interface RescheduleStagePayload {
  tripId: string;
  stageId: string;
  /** The stage's new arrival, and its departure; without one, it keeps as many nights. */
  checkIn: string;
  checkOut?: string;
  /** What the other stages do: keep, shift or adjust (ADR 228). */
  following?: string;
  extendTrip?: boolean;
  moveVisits?: boolean;
}

/** A member moves a stage of a trip, and says what follows it (ADR 228). */
export class RescheduleStageCommandEvent extends CommandEvent<RescheduleStagePayload> {}
