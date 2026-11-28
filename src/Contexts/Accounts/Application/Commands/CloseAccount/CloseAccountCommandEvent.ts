import { CommandEvent } from '@Architecture/Domain';

/** The signed-in account closes itself: its email and password go, and it can no longer sign in (request 50). */
export class CloseAccountCommandEvent extends CommandEvent<Record<string, never>> {}
