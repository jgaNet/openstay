import { CommandEvent } from '@Architecture/Domain';

/** The signed-in account changes its email: the new address is not verified, and it signs in with it (request 76). */
export class ChangeEmailCommandEvent extends CommandEvent<{ email: string }> {}
