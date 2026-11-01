import { CommandEvent } from '@Architecture/Domain';

/** The owner of an organisation removes one of its members, by the account's id. */
export class RemoveMemberCommandEvent extends CommandEvent<{ organisationId: string; accountId: string }> {}
