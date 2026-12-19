import { CommandEvent } from '@Architecture/Domain';
export interface RemoveVisitPayload {
  tripId: string;
  visitId: string;
}

/** A member removes a visit. */
export class RemoveVisitCommandEvent extends CommandEvent<RemoveVisitPayload> {}
