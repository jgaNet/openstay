import { CommandEvent } from '@Architecture/Domain';

/** Asks for a member to be removed from an organisation: the account loses its permission in it at once. */
export class RemoveMemberCommandEvent extends CommandEvent<{ organisationId: string; accountId: string }> {}
