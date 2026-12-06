import { CommandEvent } from '@Architecture/Domain';

/** An administrator removes the demo mark of an account: its listings are quoted, held and booked again. Administrators only. */
export class UnmarkAccountAsDemoCommandEvent extends CommandEvent<{ accountId: string }> {}
