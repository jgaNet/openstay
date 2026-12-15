import { CommandEvent } from '@Architecture/Domain';

/**
 * The signed-in account turns two-factor sign-in off (request 77), with its current password and a code or an unused recovery code
 * (ADR 155).
 */
export class DisableTwoFactorCommandEvent extends CommandEvent<{
  password: string;
  code?: string;
  recoveryCode?: string;
}> {}
