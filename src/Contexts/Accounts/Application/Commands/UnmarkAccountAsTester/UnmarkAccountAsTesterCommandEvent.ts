import { CommandEvent } from '@Architecture/Domain';

/** An administrator removes the test mark of an account: it is an ordinary account again. Administrators only. */
export class UnmarkAccountAsTesterCommandEvent extends CommandEvent<{ accountId: string }> {}
