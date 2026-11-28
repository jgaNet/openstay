import { CommandEvent } from '@Architecture/Domain';

/** The signed-in account confirms its pending secret with a code made from it; two-factor sign-in is then on (request 77). */
export class ConfirmTwoFactorCommandEvent extends CommandEvent<{ code: string }> {}
