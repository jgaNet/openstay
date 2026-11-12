import { CommandEvent } from '@Architecture/Domain';

/**
 * Signing in: the email and the password, and with two-factor sign-in on, a code or an unused recovery code (request 77). A command
 * anyone may send; its answer is the account the token is issued to, not the token itself, which the transport issues.
 */
export class SignInCommandEvent extends CommandEvent<{
  email: string;
  password: string;
  code?: string;
  recoveryCode?: string;
}> {}
