import { CommandEvent } from '@Architecture/Domain';

/** Asks for an account, found by its email, to be brought into an organisation with a role: `manager` or `viewer`. */
export class AddMemberCommandEvent extends CommandEvent<{ organisationId: string; email: string; role: string }> {}
