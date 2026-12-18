import { CommandEvent } from '@Architecture/Domain';
export interface RemoveMemberPayload {
  tripId: string;
  accountId: string;
}

/** The owner removes a member from a trip. */
export class RemoveMemberCommandEvent extends CommandEvent<RemoveMemberPayload> {}
