import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for an account to be made. The password is a secret: the operation record keeps none of it. `language` is the language the
 * account reads its notices in, `en` when it is left out (feature 86); its tag is the domain's to check.
 */
export class SignUpCommandEvent extends CommandEvent<{
  email: string;
  password: string;
  roles: string[];
  language?: string;
}> {}
