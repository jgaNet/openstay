import { CommandEvent } from '@Architecture/Domain';

export interface AddMemberPayload {
  organisationId: string;
  /** The email of the account brought in: an account is found by it, and no account may be brought in twice. */
  email: string;
  /** The permission it is given: `manager` or `viewer`. Any other word is refused by the domain. */
  role: string;
}

/** The owner of an organisation brings in an account by its email, or changes the role of a member already in it (ADR 28). */
export class AddMemberCommandEvent extends CommandEvent<AddMemberPayload> {}
