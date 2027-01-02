import { CommandEvent } from '@Architecture/Domain';

export interface ShareTripPayload {
  tripId: string;
}

/** A member shares their trip by a public link, from its last day on (the storm trip-review). */
export class ShareTripCommandEvent extends CommandEvent<ShareTripPayload> {}
