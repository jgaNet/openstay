import { CommandEvent } from '@Architecture/Domain';

/** The signed-in account turns two-factor sign-in off, with a code or an unused recovery code (request 77). */
export class DisableTwoFactorCommandEvent extends CommandEvent<{ code?: string; recoveryCode?: string }> {}
