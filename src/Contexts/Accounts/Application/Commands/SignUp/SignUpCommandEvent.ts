import { CommandEvent } from '@Architecture/Domain';

/** Asks for an account to be made. The password is a secret: the operation record keeps none of it. */
export class SignUpCommandEvent extends CommandEvent<{ email: string; password: string; roles: string[] }> {}
