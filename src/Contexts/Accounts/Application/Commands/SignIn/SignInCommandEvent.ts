import { CommandEvent } from '@Architecture/Domain';

/** Someone signs in with an email and a password. */
export class SignInCommandEvent extends CommandEvent<{ email: string; password: string }> {}
