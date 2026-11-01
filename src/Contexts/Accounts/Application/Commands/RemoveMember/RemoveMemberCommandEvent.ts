import { CommandEvent } from '@Architecture/Domain';

export interface RemoveMemberPayload {
  organisationId: string;
  accountId: string;
}

/** The owner of an organisation removes a member: what the member held in it is gone at once (ADR 28). */
export class RemoveMemberCommandEvent extends CommandEvent<RemoveMemberPayload> {}
