import { CommandEvent } from '@Architecture/Domain';
export interface DeleteTripPayload {
  tripId: string;
}

/** The owner deletes a trip. */
export class DeleteTripCommandEvent extends CommandEvent<DeleteTripPayload> {}
