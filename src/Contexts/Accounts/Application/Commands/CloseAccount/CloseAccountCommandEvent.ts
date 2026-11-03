import { CommandEvent } from '@Architecture/Domain';

/** The signed-in account closes itself. There is nothing to say: the account is the caller (feature 50). */
export class CloseAccountCommandEvent extends CommandEvent<Record<string, never>> {}
