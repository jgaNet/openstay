import { CommandEvent } from '@Architecture/Domain';
export interface RenewInvitationPayload {
  tripId: string;
}

/** The owner renews a trip's invitation; the old link answers no more. */
export class RenewInvitationCommandEvent extends CommandEvent<RenewInvitationPayload> {}
