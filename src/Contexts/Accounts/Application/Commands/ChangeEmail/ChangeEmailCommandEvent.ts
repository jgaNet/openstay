import { CommandEvent } from '@Architecture/Domain';

/**
 * The signed-in account changes its email: the new address is not verified, and it signs in with it (request 76). The person proves
 * it is them with the current password and, with two-factor sign-in on, a code or an unused recovery code (ADR 155).
 */
export class ChangeEmailCommandEvent extends CommandEvent<{
  email: string;
  password: string;
  code?: string;
  recoveryCode?: string;
}> {}
