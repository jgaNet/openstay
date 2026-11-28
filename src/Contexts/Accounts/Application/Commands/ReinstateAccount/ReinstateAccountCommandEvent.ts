import { CommandEvent } from '@Architecture/Domain';

/** An administrator reinstates a suspended account, with a note (request 66). Refused at once unless the caller is an administrator. */
export class ReinstateAccountCommandEvent extends CommandEvent<{ accountId: string; note: string }> {}
