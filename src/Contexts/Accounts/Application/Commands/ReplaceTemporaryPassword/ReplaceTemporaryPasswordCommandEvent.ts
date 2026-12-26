import { CommandEvent } from '@Architecture/Domain';

/**
 * An invited account sets its own password in place of the temporary one it was sent (ADR 237): its email, the temporary
 * password, and its own. Both are secrets: the operation record keeps none of them.
 */
export class ReplaceTemporaryPasswordCommandEvent extends CommandEvent<{
  email: string;
  temporaryPassword: string;
  password: string;
}> {}
