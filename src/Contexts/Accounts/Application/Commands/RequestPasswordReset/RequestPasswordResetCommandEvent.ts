import { CommandEvent } from '@Architecture/Domain';

/** Anyone asks for a new password for the account of an email: a link is sent to it, if it has one that can sign in (ADR 128). */
export class RequestPasswordResetCommandEvent extends CommandEvent<{ email: string }> {}
