import { CommandEvent } from '@Architecture/Domain';

/**
 * Sets a new password through the link sent by email (ADR 128): the account and the token the link carries, and the new
 * password. The password is a secret: the operation record keeps none of it.
 */
export class ResetPasswordCommandEvent extends CommandEvent<{ accountId: string; token: string; password: string }> {}
