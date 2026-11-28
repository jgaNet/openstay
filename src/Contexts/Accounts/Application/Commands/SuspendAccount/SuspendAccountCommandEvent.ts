import { CommandEvent } from '@Architecture/Domain';

/** An administrator suspends an account, with the reason it is given (request 66). Refused at once unless the caller is an administrator. */
export class SuspendAccountCommandEvent extends CommandEvent<{ accountId: string; reason: string }> {}
