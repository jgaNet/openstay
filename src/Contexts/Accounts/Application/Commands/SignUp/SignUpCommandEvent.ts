import { CommandEvent } from '@Architecture/Domain';

/** Someone signs up with an email, a password and the roles they want. */
export class SignUpCommandEvent extends CommandEvent<{ email: string; password: string; roles: string[] }> {}
