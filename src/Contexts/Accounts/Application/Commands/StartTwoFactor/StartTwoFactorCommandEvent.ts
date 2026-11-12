import { CommandEvent } from '@Architecture/Domain';

/** The signed-in account asks for a secret to turn two-factor sign-in on; it is not on until the secret is confirmed (request 77). */
export class StartTwoFactorCommandEvent extends CommandEvent<Record<string, never>> {}
