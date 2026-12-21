import { CommandEvent } from '@Architecture/Domain';

export interface DetachVisitPayload {
  tripId: string;
  visitId: string;
}

/** A member detaches a visit from a trip into their own agenda (ADR 192). */
export class DetachVisitCommandEvent extends CommandEvent<DetachVisitPayload> {}
