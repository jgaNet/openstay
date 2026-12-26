import { CommandEvent } from '@Architecture/Domain';

export interface InviteCompanionPayload {
  tripId: string;
  email: string;
}

/** A member invites a companion by email into the trip (ADR 237). */
export class InviteCompanionCommandEvent extends CommandEvent<InviteCompanionPayload> {}
