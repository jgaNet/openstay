import { CommandEvent } from '@Architecture/Domain';

export interface JoinTripPayload {
  invitation: string;
}

/** A signed-in account joins a trip by its invitation link. */
export class JoinTripCommandEvent extends CommandEvent<JoinTripPayload> {}
