import { CommandEvent } from '@Architecture/Domain';
export interface RemoveTripMemberPayload {
  tripId: string;
  accountId: string;
}

/** The owner removes a member from a trip. */
export class RemoveTripMemberCommandEvent extends CommandEvent<RemoveTripMemberPayload> {}
