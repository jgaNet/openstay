import { CommandEvent } from '@Architecture/Domain';

/** The signed-in account gives back the code sent to its email, to verify it (request 76). */
export class VerifyEmailCommandEvent extends CommandEvent<{ code: string }> {}
