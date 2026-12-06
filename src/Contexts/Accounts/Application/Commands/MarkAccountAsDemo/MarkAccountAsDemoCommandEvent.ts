import { CommandEvent } from '@Architecture/Domain';

/**
 * An administrator marks a host's account as a demo account: every listing of the host, existing and to come, is an example, which
 * nobody quotes, holds or books. Refused at once unless the caller is an administrator.
 */
export class MarkAccountAsDemoCommandEvent extends CommandEvent<{ accountId: string }> {}
