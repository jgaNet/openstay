import { CommandEvent } from '@Architecture/Domain';

/**
 * An administrator marks an account as a test account (ADR 212): it finds and books the test listings only, and its own listings are
 * test listings, which only test accounts read and book. Refused at once unless the caller is an administrator.
 */
export class MarkAccountAsTesterCommandEvent extends CommandEvent<{ accountId: string }> {}
